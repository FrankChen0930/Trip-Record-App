import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bootstrap, productionStorageName } from './bootstrap.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const sql=path=>readFile(new URL('../../supabase/'+path,import.meta.url),'utf8');
let db, forward, rollback;
const rows=async(q,args=[]) => (await db.query(q,args)).rows;
const denied=async(q,args=[])=>assert.rejects(db.query(q,args),e=>e.code==='42501');
async function as(role,user,fn) {
  await db.exec(`set role ${role}`);
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user?id(user):null})]);
  try{return await fn();}finally{await db.exec('reset role');}
}
const coverA=`covers/${id(40)}/a.jpg`,coverB=`covers/${id(41)}/b.jpg`;
before(async()=>{
  db=await bootstrap();
  await db.exec(`create table auth.identities(user_id uuid,provider text,identity_data jsonb);
    create or replace function auth.uid() returns uuid language sql stable as $$select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid$$;
    insert into auth.users(id) values('${id(22)}'),('${id(999)}');
    update trip_members set user_id='${id(22)}' where id='${id(22)}';
    grant usage on schema public,auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;`);
  await db.exec(await sql('hotfix/20261225000100_hotfix_rls.sql'));
  await db.exec(`create schema storage;
    create table storage.objects(id uuid default gen_random_uuid() primary key,bucket_id text,name text,owner uuid,metadata jsonb);
    create table storage.buckets(id text primary key,name text,public boolean);
    insert into storage.buckets(id,name,public) values('trip-covers','trip-covers',true),('trip-photos','trip-photos',true),('other','other',true);
    grant usage on schema storage to anon,authenticated;
    grant all on storage.objects to anon,authenticated;
    insert into storage.objects(bucket_id,name,owner) values
     ('trip-covers','${coverA}','${id(2)}'),('trip-covers','${coverB}','${id(22)}'),
     ('trip-covers','covers/legacy.jpg','${id(2)}'),
     ('trip-photos','legacy/a.jpg','${id(2)}'),('trip-photos','legacy/b.jpg','${id(22)}');
    update trips set cover_url='${coverA}' where id='${id(40)}';
    update trips set cover_url='https://synthetic.supabase.test/storage/v1/object/public/trip-covers/${coverB}' where id='${id(41)}';
    update trips set cover_url='https://synthetic.supabase.test/storage/v1/object/sign/trip-covers/covers/legacy.jpg?token=synthetic' where id='${id(42)}';
    insert into trip_photos(day,trip_id,url,is_storage) values
     (1,'${id(40)}','https://synthetic.supabase.test/storage/v1/object/public/trip-photos/legacy/a.jpg',false),
     (1,'${id(41)}','https://synthetic.supabase.test/storage/v1/object/sign/trip-photos/legacy/b.jpg?token=synthetic',false);`);
  await db.exec(await sql(`migrations/${productionStorageName}`));
  forward=await sql('hotfix/20261225000200_storage_media_policies.sql');
  rollback=await sql('hotfix/20261225000200_storage_media_policies.rollback.sql');
});
after(async()=>{await db?.close();});
test('verified storage baseline is guarded, idempotent, private; lockdown bounds all seven permissive policies',async()=>{
  // Missing local buckets must be reproduced too, not merely updated if present.
  await db.exec("delete from storage.buckets where id='trip-photos'");
  await db.exec(await sql(`migrations/${productionStorageName}`));
  assert.equal((await rows("select * from pg_policies where schemaname='storage' and permissive='PERMISSIVE'")).length,7);
  assert.deepEqual((await rows("select public from storage.buckets where id in ('trip-covers','trip-photos')")).map(r=>r.public),[false,false]);
  for(const [role,user] of [['anon',null],['authenticated',999],['authenticated',2],['authenticated',1]]) await as(role,user,async()=>{
    assert.equal((await rows('select * from storage.objects')).length,0);
    await denied("insert into storage.objects(bucket_id,name) values('trip-covers','blocked')");
    assert.equal((await rows('update storage.objects set name=name returning id')).length,0);
    assert.equal((await rows('delete from storage.objects returning id')).length,0);
  });
  await db.exec('begin');await db.exec(forward);await db.exec('commit');
  // Merely applying replacements must leave even admin locked out.
  await as('authenticated',1,async()=>assert.equal((await rows('select * from storage.objects')).length,0));
  await db.exec('begin; drop policy trip_record_emergency_lockdown on storage.objects; commit;');
});
test('replacement policies deny anon/unbound CRUD despite unconditional PUBLIC policies; helper is authenticated only',async()=>{
  for(const [role,user] of [['anon',null],['authenticated',999]]) await as(role,user,async()=>{
    assert.equal((await rows('select * from storage.objects')).length,0);
    for(const bucket of ['trip-covers','trip-photos']) await denied('insert into storage.objects(bucket_id,name,owner) values($1,$2,auth.uid())',[bucket,coverA]);
    assert.equal((await rows('update storage.objects set name=name returning id')).length,0);
    assert.equal((await rows('delete from storage.objects returning id')).length,0);
    if(role==='anon') await denied("select app_storage_media_allowed('trip-covers',$1,'select',null)",[coverA]);
  });
});
test('member reads own covers and legacy photos; signed legacy references and other-group boundaries work',async()=>{
  await as('authenticated',2,async()=>{
    assert.deepEqual((await rows('select name from storage.objects order by name')).map(r=>r.name).sort(),[coverA,'covers/legacy.jpg','legacy/a.jpg'].sort());
    assert.equal((await rows('update storage.objects set metadata=\'{"synthetic":true}\' where name=$1 returning id',[coverA])).length,1);
    await denied("update storage.objects set bucket_id='other' where name=$1",[coverA]);
    await denied("update storage.objects set id=gen_random_uuid(),bucket_id='other' where name=$1",[coverA]);
    await denied('update storage.objects set name=$1 where name=$2',[`covers/${id(41)}/moved.jpg`,coverA]);
    for(const name of [coverB,'covers/legacy.jpg','legacy/a.jpg']) {
      assert.equal((await rows('update storage.objects set name=name where name=$1 returning id',[name])).length,0);
      assert.equal((await rows('delete from storage.objects where name=$1 returning id',[name])).length,0);
    }
    await denied("insert into storage.objects(bucket_id,name,owner) values('trip-covers',$1,auth.uid())",[`covers/${id(41)}/bad.jpg`]);
    await denied("insert into storage.objects(bucket_id,name,owner) values('trip-covers','covers/legacy-new.jpg',auth.uid())");
    await denied("insert into storage.objects(bucket_id,name,owner) values('trip-photos','new.jpg',auth.uid())");
    await rows("insert into storage.objects(bucket_id,name,owner) values('trip-covers',$1,auth.uid())",[`covers/${id(40)}/new.jpg`]);
  });
  await as('authenticated',22,async()=>assert.deepEqual((await rows('select name from storage.objects order by name')).map(r=>r.name).sort(),[coverB,'legacy/b.jpg'].sort()));
  // Ownership is required in addition to membership on both old and new positions.
  await db.query('update storage.objects set owner=$1 where name=$2',[id(1),coverA]);
  await as('authenticated',2,async()=>{
    assert.equal((await rows('update storage.objects set name=name where name=$1 returning id',[coverA])).length,0);
    assert.equal((await rows('delete from storage.objects where name=$1 returning id',[coverA])).length,0);
  });
});
test('Storage reference matching decodes paths exactly, rejects suffix/wildcard confusion and malformed URI bytes',async()=>{
  await db.exec('begin');
  try {
    for(const [url,name,expected] of [
      ['https://synthetic.supabase.test/storage/v1/object/public/trip-covers/covers/a%20b.jpg','covers/a b.jpg',true],
      ['https://synthetic.supabase.test/storage/v1/object/sign/trip-covers/covers/%E6%97%85.jpg?token=synthetic','covers/旅.jpg',true],
      ['https://synthetic.supabase.test/storage/v1/object/public/trip-covers/other/trip-covers/hidden.jpg','hidden.jpg',false],
      ['https://synthetic.supabase.test/storage/v1/object/public/trip-covers/covers/aX.jpg','covers/a_.jpg',false],
      ['https://synthetic.supabase.test/storage/v1/object/public/trip-covers/covers/%zz.jpg','covers/a.jpg',false],
      ['https://synthetic.supabase.test/storage/v1/object/public/trip-covers/covers/%FF.jpg','covers/a.jpg',false],
    ]) {
      await as('authenticated',1,async()=>rows('update trips set cover_url=$1 where id=$2',[url,id(40)]));
      await as('authenticated',2,async()=>assert.equal((await rows("select app_storage_media_allowed('trip-covers',$1,'select',null) allowed",[name]))[0].allowed,expected));
    }
  } finally { await db.exec('rollback; reset role'); }
});
test('R5-1 references cannot grant known cross-group Storage objects',async()=>{
  await as('authenticated',2,async()=>{
    assert.equal((await rows('select name from storage.objects where name=$1',[coverB])).length,0);
    await denied('update trips set cover_url=$1 where id=$2',[`https://synthetic.supabase.co/storage/v1/object/public/trip-covers/${coverB}`,id(40)]);
    await denied('insert into trip_photos(day,trip_id,url,is_storage) values(1,$1,$2,false)',[id(40),'https://synthetic.supabase.co/storage/v1/object/public/trip-photos/legacy/b.jpg']);
    assert.equal((await rows('select name from storage.objects where name=$1',[coverB])).length,0);
    await denied('insert into trip_photos(day,trip_id,url,is_storage) values(1,$1,$2,false)',[id(40),'legacy/b.jpg']);
    assert.equal((await rows("select name from storage.objects where name='legacy/b.jpg'")).length,0);
  });
});
test('read-only preflight inventories every storage table and reports only differing names',async()=>{
  await db.exec('begin');
  try {
    // Reproduce initial production state inside a disposable transaction.
    await db.exec(rollback.replace(/^begin;|^commit;/gm,''));
    await db.exec("create policy bucket_inventory_probe on storage.buckets for select to public using(true)");
    const preflight=await sql('hotfix/storage_policy_preflight_readonly.sql');
    const reports=await db.exec(preflight);
    assert.ok(reports[0].rows.some(r=>r.tablename==='buckets' && r.policyname==='bucket_inventory_probe'));
    assert.ok(reports[1].rows.some(r=>r.id==='other'));
    assert.deepEqual(reports.at(-1).rows,[{fingerprint:'MATCH',differing_policy_names:[]}]);
    await db.exec('alter policy "all 156oi09_0" on storage.objects rename to renamed_legacy');
    assert.deepEqual((await db.exec(preflight)).at(-1).rows,[{fingerprint:'DRIFT',differing_policy_names:['all 156oi09_0','renamed_legacy']}]);
    await assert.rejects(db.exec(forward),/STORAGE_POLICY_DRIFT/);
  } finally { await db.exec('rollback; reset role'); }
});
async function configureCleanupChecks() {
  for(const [key,value] of Object.entries({member:id(2),admin:id(1),unbound:id(999),own_cover:coverA,own_photo:'legacy/a.jpg',other_cover:coverB,other_photo:'legacy/b.jpg'})) {
    await db.query("select set_config($1,$2,false)",['app_hotfix.check_'+key,value]);
  }
}
async function mediaAccessSnapshot() {
  const result=[];
  for(const [role,user] of [['anon',null],['authenticated',999],['authenticated',2],['authenticated',22],['authenticated',1]]) {
    result.push(await as(role,user,()=>rows("select bucket_id,name from storage.objects where bucket_id in ('trip-covers','trip-photos') order by bucket_id,name")));
  }
  return result;
}
test('cleanup preserves media ACL, denies other buckets, rollback restores exact legacy policies under guards',async()=>{
  await configureCleanupChecks();
  await db.exec("insert into storage.objects(bucket_id,name) values('other','non-media-probe')");
  const before=await mediaAccessSnapshot();
  const cleanup=await sql('hotfix/20261225000300_storage_legacy_policy_cleanup.sql');
  const undo=await sql('hotfix/20261225000300_storage_legacy_policy_cleanup.rollback.sql');
  const originals=await rows("select policyname,permissive,roles,cmd,qual,with_check from pg_policies where schemaname='storage' and tablename='objects' order by policyname");
  await db.exec(cleanup);
  assert.deepEqual(await mediaAccessSnapshot(),before);
  assert.equal((await rows("select * from pg_policies where schemaname='storage' and tablename='objects'")).length,12);
  for(const [role,user] of [['anon',null],['authenticated',999],['authenticated',2],['authenticated',1]]) await as(role,user,async()=>{
    assert.equal((await rows("select * from storage.objects where bucket_id='other'")).length,0);
    await denied("insert into storage.objects(bucket_id,name) values('other','blocked')");
    assert.equal((await rows("update storage.objects set name=name where bucket_id='other' returning id")).length,0);
    assert.equal((await rows("delete from storage.objects where bucket_id='other' returning id")).length,0);
  });
  await as('authenticated',2,async()=>{
    await rows("insert into storage.objects(bucket_id,name,owner) values('trip-covers',$1,auth.uid())",[`covers/${id(40)}/cleanup-probe.jpg`]);
    await denied("insert into storage.objects(bucket_id,name,owner) values('trip-covers',$1,auth.uid())",[`covers/${id(41)}/cleanup-probe.jpg`]);
    await denied("insert into storage.objects(bucket_id,name) values('trip-photos','cleanup-probe.jpg')");
  });
  await as('authenticated',1,async()=>{
    assert.equal((await rows("delete from storage.objects where name=$1 returning id",[`covers/${id(40)}/cleanup-probe.jpg`])).length,1);
    await denied("insert into storage.objects(bucket_id,name) values('trip-photos','cleanup-admin-probe.jpg')");
  });
  await db.exec(undo);
  assert.deepEqual(await mediaAccessSnapshot(),before);
  assert.deepEqual(await rows("select policyname,permissive,roles,cmd,qual,with_check from pg_policies where schemaname='storage' and tablename='objects' order by policyname"),originals);
  await as('anon',null,async()=>assert.equal((await rows("select * from storage.objects where bucket_id='other'")).length,1));
  await db.exec("delete from storage.objects where bucket_id='other'");
});
test('cleanup refuses renamed or changed policies and caller failures roll back every drop',async()=>{
  const cleanup=await sql('hotfix/20261225000300_storage_legacy_policy_cleanup.sql');
  await db.exec('alter policy "all 156oi09_0" on storage.objects rename to renamed_legacy');
  await assert.rejects(db.exec(cleanup),/STORAGE_POLICY_DRIFT: all 156oi09_0, renamed_legacy/);
  await db.exec('rollback; alter policy renamed_legacy on storage.objects rename to "all 156oi09_0"');
  await db.exec('alter policy "all 156oi09_2" on storage.objects with check (true)');
  await assert.rejects(db.exec(cleanup),/STORAGE_POLICY_DRIFT: all 156oi09_2/);
  await db.exec('rollback; drop policy "all 156oi09_2" on storage.objects; create policy "all 156oi09_2" on storage.objects for update to public using(true)');
  await db.query("select set_config('app_hotfix.check_member',$1,false)",[id(999)]);
  await assert.rejects(db.exec(cleanup),/STORAGE_CALLER_FIXTURES_MUST_DIFFER/);
  await db.exec('rollback');
  assert.equal((await rows("select * from pg_policies where schemaname='storage' and tablename='objects'")).length,19);
  await configureCleanupChecks();
  await db.exec(await sql('hotfix/storage_media_relock.sql'));
  await db.exec(cleanup);
  await as('authenticated',1,async()=>assert.equal((await rows('select * from storage.objects')).length,0));
  await db.exec(await sql('hotfix/20261225000300_storage_legacy_policy_cleanup.rollback.sql'));
  await db.exec('drop policy trip_record_emergency_lockdown on storage.objects');
});
test('admin reads all, may delete legacy; trip-photos writes still forbidden; helper uses empty search_path',async()=>{
  await as('authenticated',1,async()=>{
    assert.equal((await rows('select * from storage.objects')).length,6);
    assert.equal((await rows("delete from storage.objects where name='covers/legacy.jpg' returning id")).length,1);
    assert.equal((await rows("delete from storage.objects where name='legacy/b.jpg' returning id")).length,1);
    await denied("insert into storage.objects(bucket_id,name) values('trip-photos','admin.jpg')");
    assert.equal((await rows("update storage.objects set name=name where bucket_id='trip-photos' returning id")).length,0);
  });
  const [fn]=await rows("select prosecdef,proconfig from pg_proc where proname='app_storage_media_allowed'");
  assert.equal(fn.prosecdef,true);assert.ok(fn.proconfig.includes('search_path=""'));
});
test('candidate transaction failure preserves lockdown; media rollback restores lockdown and seven original policies; relock idempotent',async()=>{
  // Core reapply and postcheck recognize only the reviewed media helper signature.
  await db.exec(await sql('hotfix/20261225000100_hotfix_rls.sql'));
  // Core reapplication cannot downgrade the media reference-injection guard.
  await as('authenticated',2,async()=>{
    await denied('insert into trip_photos(day,trip_id,url,is_storage) values(1,$1,$2,false)',[id(40),'trip-photos/legacy/b.jpg']);
  });
  const reports=await db.exec(await sql('hotfix/postcheck_readonly.sql'));
  assert.ok(reports.some(report=>report.rows.some(row=>row.unexpected_executable_definers===0)));
  assert.deepEqual(reports.flatMap(report=>report.rows).filter(row=>row.trigger_name).map(row=>[row.trigger_name,row.tgenabled]).sort(),[['hotfix_cover_reference','O'],['hotfix_photo_reference','O']]);
  // Reapply media without overwriting the original lockdown-present snapshot.
  await db.exec('begin');await db.exec(forward);await db.exec('commit');
  await db.exec(rollback);
  assert.deepEqual(await rows("select tgname from pg_trigger where tgname in ('hotfix_cover_reference','hotfix_photo_reference')"),[{tgname:'hotfix_photo_reference'}]);
  assert.deepEqual(await rows("select proname from pg_proc where proname in ('app_check_cover_reference','app_check_photo_reference')"),[{proname:'app_check_photo_reference'}]);
  await as('authenticated',2,async()=>{
    await denied('insert into trip_photos(day,url,trip_id,is_storage,storage_path) values(1,$$$$,$1,true,$2)',[id(40),`trips/${id(41)}/day1/blocked.jpg`]);
  });
  for(const user of [2,1]) await as('authenticated',user,async()=>assert.equal((await rows('select * from storage.objects')).length,0));
  // Explicit dependency order: media rollback then core rollback, never CASCADE.
  await db.exec(await sql('hotfix/20261225000100_hotfix_rls.rollback.sql'));
  await db.exec(await sql('hotfix/20261225000100_hotfix_rls.sql'));
  const originals=await rows("select policyname from pg_policies where schemaname='storage' order by policyname");
  assert.equal(originals.length,8);
  await db.exec('begin');await db.exec(forward);
  await db.exec('savepoint candidate; drop policy trip_record_emergency_lockdown on storage.objects;');
  await as('authenticated',2,async()=>assert.ok((await rows('select * from storage.objects')).length>0));
  await db.exec('rollback to candidate; rollback;');
  assert.deepEqual(await rows("select policyname from pg_policies where schemaname='storage' order by policyname"),originals);
  await db.exec(await sql('hotfix/storage_media_relock.sql'));await db.exec(await sql('hotfix/storage_media_relock.sql'));
  await as('authenticated',1,async()=>assert.equal((await rows('select * from storage.objects')).length,0));
  assert.doesNotMatch(forward,/^\s*(drop|alter) policy.*trip_record_emergency_lockdown/im);
});
test('RC9: relock and storage baseline never ALTER the table while RLS is on, and fail closed when it is off',async()=>{
  // Real Supabase: storage.objects belongs to supabase_storage_admin, so postgres gets 42501 on ALTER.
  await db.exec(`create function refuse_alter() returns event_trigger language plpgsql as $$ begin
      raise exception 'must be owner of table objects' using errcode='42501'; end $$;
    create event trigger refuse_alter on ddl_command_start when tag in ('ALTER TABLE') execute function refuse_alter();`);
  const locked=async()=>(await rows("select count(*)::int n from pg_policies where schemaname='storage' and policyname='trip_record_emergency_lockdown' and permissive='RESTRICTIVE'"))[0].n;
  try {
    await db.exec("update storage.buckets set public=true where id='trip-photos'");
    await db.exec(await sql('hotfix/storage_media_relock.sql'));
    await db.exec(await sql(`migrations/${productionStorageName}`));
    assert.equal(await locked(),1);
    assert.deepEqual((await rows("select public from storage.buckets where id in ('trip-covers','trip-photos')")).map(r=>r.public),[false,false]);
    await db.exec('alter event trigger refuse_alter disable;alter table storage.objects disable row level security;alter event trigger refuse_alter enable;');
    await assert.rejects(db.exec(await sql('hotfix/storage_media_relock.sql')),e=>e.code==='42501');
    await db.exec('rollback');
  } finally {
    await db.exec('alter event trigger refuse_alter disable;drop event trigger refuse_alter;drop function refuse_alter();alter table storage.objects enable row level security;');
  }
});
