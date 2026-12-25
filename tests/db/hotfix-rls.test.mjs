import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bootstrap, productionStorageName } from './bootstrap.mjs';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const tables = ['groups','trips','trip_members','group_members','trip_itinerary','trip_accommodations','trip_photos','trip_member_ticket_status','trip_expenses','trip_bucket_list','trip_memos','trip_journals','wish_places'];
const children = tables.slice(4).filter(t=>t!=='wish_places');
const payload = t => ({
 trip_itinerary: [',day,location', ",91,'Demo activity'"],
 trip_accommodations: [',day,name', ",92,'Demo stay'"],
 trip_photos: [',day,url', ",1,''"],
 trip_expenses: [',item_name,amount,payer,participants', ",'Demo expense',0,'Demo',array['Demo']"],
 trip_bucket_list: [',category,title', ",'note','Demo bucket'"],
 trip_memos: [',content', ",'Demo memo'"], trip_journals: [',day,content', ",99,'Demo journal'"],
 trip_member_ticket_status: [',member_name', ",'Demo member'"]
 }[t]);
const validInsert = t => {
  if (t==='groups') return "insert into groups(name) values('Demo group')";
  if (t==='trips') return `insert into trips(name,group_id) values('Demo trip','${id(10)}')`;
  if (t==='trip_members') return "insert into trip_members(nickname) values('Demo member')";
  if (t==='group_members') return `insert into group_members(group_id,member_id) values('${id(10)}','${id(22)}')`;
  if (t==='wish_places') return `insert into wish_places(title,found_by) values('Demo wish','${id(21)}')`;
  const [extra,values]=payload(t);
  return `insert into ${t}(${t==='trip_member_ticket_status'?'itinerary_id':'trip_id'}${extra}) values('${id(t==='trip_member_ticket_status'?50:40)}'${values})`;
};
let db, forward, rollback, storage;
const rows = async (sql, args=[]) => (await db.query(sql,args)).rows;
const denied = async (sql,args=[]) => assert.rejects(db.query(sql,args),e=>e.code==='42501');
async function as(role,user,fn) {
  await db.exec(`set role ${role}`);
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user? id(user):null})]);
  try { return await fn(); } finally {
    try { await db.exec('reset role'); } catch { await db.exec('rollback; reset role'); }
  }
}
before(async()=>{
  db=await bootstrap();
  forward=await readFile(new URL('../../supabase/hotfix/20261225000100_hotfix_rls.sql',import.meta.url),'utf8');
  rollback=await readFile(new URL('../../supabase/hotfix/20261225000100_hotfix_rls.rollback.sql',import.meta.url),'utf8');
  storage=await readFile(new URL('../../supabase/hotfix/storage_policies_draft.sql',import.meta.url),'utf8');
  await db.exec(`create schema storage; create table storage.objects(name text primary key,bucket_id text,owner uuid);
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon,authenticated; grant all on storage.objects to anon,authenticated;
    create policy legacy_storage on storage.objects for all to public using(true) with check(true);
    create table auth.identities(user_id uuid,provider text,identity_data jsonb);
    create sequence public.legacy_sequence; grant all on sequence public.legacy_sequence to authenticated;
    create schema sequence_fixture;
    grant usage on schema sequence_fixture to authenticated;
    create sequence sequence_fixture.memo_default_sequence;
    grant all on sequence sequence_fixture.memo_default_sequence to authenticated;
    alter table public.trip_memos alter column sort_order set default nextval('sequence_fixture.memo_default_sequence');
    create sequence public.accommodation_default_sequence start 500;
    alter table public.trip_accommodations alter column day set default nextval('public.accommodation_default_sequence');
    create sequence public.itinerary_owned_sequence owned by public.trip_itinerary.day;
    grant all on sequence public.itinerary_owned_sequence to authenticated;
    create or replace function auth.uid() returns uuid language sql stable as $$ select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid $$;
    insert into auth.users(id,email,email_confirmed_at) values('${id(999)}','unbound@example.test',now());
    grant usage on schema public,auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;
    grant all on all tables in schema public to anon,authenticated;
    grant select(pin,email),update(role) on trip_members to anon,authenticated;
    insert into trips(id,name) values('${id(43)}','Null group fixture');
    insert into trip_member_ticket_status(itinerary_id,member_name) values('${id(50)}','FixtureShared');`);
  // Ensure every child has at least one A and B row (baseline seed omits some A children).
  for(const t of children.filter(t=>t!=='trip_member_ticket_status')) {
    const [extra, values]=payload(t);
    await db.exec(`insert into ${t}(trip_id${extra}) values('${id(40)}'${values})`);
  }
  // Retained broad legacy policies must NOT weaken restrictive guards.
  for(const t of tables) await db.exec(`create policy legacy_broad on ${t} for all to authenticated using(true) with check(true)`);
  await db.exec(forward);
});
after(async()=>{await db?.close();});
test('anon has no CRUD on all 13 tables or helper execution', async()=>{
  await as('anon',null,async()=>{
    for(const t of tables) {
      for(const sql of [`select id from ${t}`,validInsert(t),`update ${t} set id=id`,`delete from ${t}`]) await denied(sql);
    }
    await denied('select public.app_is_active_member()');
    await denied('select pin from trip_members');
  });
});
test('unbound authenticated sees zero rows everywhere and cannot write',async()=>{
  await as('authenticated',999,async()=>{
    for(const t of tables) {
      assert.equal((await rows(`select id from ${t}`)).length,0,t);
      await denied(validInsert(t));
      assert.equal((await rows(`delete from ${t} returning id`)).length,0);
      if (t !== 'trip_members') assert.equal((await rows(`update ${t} set id=id returning id`)).length,0);
    }
    assert.deepEqual(await rows('select * from app_list_members()'),[]);
  });
});
test('group A child isolation: read, insert, update, delete, and moving rows, every child including ticket join',async()=>{
  await as('authenticated',2,async()=>{
    assert.deepEqual((await rows('select id from trips order by id')).map(x=>x.id),[id(40),id(42)]);
    for(const t of children) {
      const ticket=t==='trip_member_ticket_status';
      const column=ticket?'itinerary_id':'trip_id';
      const a=ticket?id(50):id(40),b=ticket?id(51):id(41);
      assert.ok((await rows(`select id from ${t} where ${column}=$1`,[a])).length>0,t);
      assert.equal((await rows(`select id from ${t} where ${column}=$1`,[b])).length,0,t);
      assert.equal((await rows(`update ${t} set ${column}=$1 where ${column}=$1 returning id`,[b])).length,0,t);
      assert.equal((await rows(`delete from ${t} where ${column}=$1 returning id`,[b])).length,0,t);
      await denied(`update ${t} set ${column}=$1 where ${column}=$2`,[b,a]);
      const [extra, vals]=payload(t);
      await denied(`insert into ${t}(${column}${extra}) values($1${vals})`,[b]);
      // Own-group co-editing really works, then undo to keep historical fixture intact.
      assert.ok((await rows(`update ${t} set ${column}=$1 where ${column}=$1 returning id`,[a])).length>0,t);
    }
    await denied("insert into trips(name,group_id) values('Demo',$1)",[id(11)]);
    await denied('update trips set group_id=$1 where id=$2',[id(11),id(40)]);
    assert.equal((await rows('delete from trips where id=$1 returning id',[id(43)])).length,0);
    assert.equal((await rows('select * from trip_expenses where trip_id=$1',[id(40)]))[0].participants.includes('FixtureShared'),true);
    assert.ok((await rows('select * from app_list_members()')).some(m=>m.id===id(23))); // still unbound
  });
});
test('sensitive columns and membership cannot escalate, safe roster hides others email, admin manages via RPC',async()=>{
  await as('authenticated',2,async()=>{
    for(const column of ['role','user_id','email','pin']) await denied(`update trip_members set ${column}=${column} where id=$1`,[id(21)]);
    await denied('select pin from trip_members'); await denied('select email from trip_members');
    assert.equal((await rows('select email from app_list_members() where id=$1',[id(23)]))[0].email,null);
    assert.equal((await rows('select email from app_list_members() where id=$1',[id(21)]))[0].email,'alpha@example.test');
    for(const t of ['groups','group_members']) {
      await denied(validInsert(t));
      assert.equal((await rows(`update ${t} set id=id returning id`)).length,0);
      assert.equal((await rows(`delete from ${t} returning id`)).length,0);
      if (t !== 'trip_members') assert.equal((await rows(`update ${t} set id=id returning id`)).length,0);
    }
    await denied("select app_admin_update_member($1,null,'admin',null)",[id(21)]);
    assert.equal((await rows('update trip_members set nickname=nickname where id=$1 returning id',[id(21)])).length,1);
    assert.equal((await rows('update trip_members set nickname=nickname where id=$1 returning id',[id(23)])).length,0);
  });
  await as('authenticated',1,async()=>{
    assert.equal((await rows('select id from trips where id=$1',[id(43)])).length,1);
    await rows("select app_admin_update_member($1,'shared@example.test','admin',null)",[id(23)]);
    assert.equal((await rows('select role from app_list_members() where id=$1',[id(23)]))[0].role,'admin');
    await rows("select app_admin_update_member($1,'shared@example.test','member',null)",[id(23)]);
    await assert.rejects(db.query("select app_admin_update_member($1,'shared@example.test','member',$2)",[id(23),id(2)]),e=>e.code==='23505');
    assert.equal((await rows('select email from app_list_members() where id=$1',[id(23)]))[0].email,'shared@example.test');
    assert.equal((await rows('update groups set name=name returning id')).length,2);
    await denied('select pin from trip_members');
  });
  await as('authenticated',2,async()=>assert.equal((await rows('select email from app_list_members() where id=$1',[id(23)]))[0].email,null));
});
test('wish_places scoped by found_by, legacy null owner admin only',async()=>{
  await as('authenticated',2,async()=>{
    assert.deepEqual((await rows('select id from wish_places')).map(x=>x.id),[id(101)]);
    await denied('update wish_places set found_by=$1 where id=$2',[id(22),id(101)]);
    await denied("insert into wish_places(title,found_by) values('blocked',$1)",[id(22)]);
  });
});
test('verified exact email only: unverified, mismatch, wildcard, member bound, duplicate, already bound',async()=>{
  for(const [n,email,confirmed] of [[3,'SHARED@example.test',false],[4,'absent@example.test',true],[5,'alpha@example.test',true],[6,'%@example.test',true]])
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,$3)',[id(n),email,confirmed?'2026-12-24':null]);
  for(const [n,email,verified] of [[3,'SHARED@example.test',false],[4,'absent@example.test',true],[5,'alpha@example.test',true],[6,'%@example.test',true]])
    await db.query("insert into auth.identities values($1,'google',$2)",[id(n),JSON.stringify({email,email_verified:verified})]);
  await db.query(`update auth.users set raw_user_meta_data='{"email_verified":true}'::jsonb,raw_app_meta_data='{"provider":"google"}'::jsonb where id=$1`,[id(3)]);
  const claim=async n=>as('authenticated',n,async()=> (await rows('select app_claim_member_by_verified_email() as reason'))[0].reason);
  assert.equal(await claim(3),'EMAIL_UNVERIFIED');assert.equal(await claim(4),'EMAIL_MISMATCH');assert.equal(await claim(5),'MEMBER_BOUND');assert.equal(await claim(6),'EMAIL_MISMATCH');
  await db.exec('drop index trip_members_email_unique');
  await db.query("insert into trip_members(email) values('shared@example.test')");
  await db.query('update auth.users set email_confirmed_at=now() where id=$1',[id(3)]);
  await db.query(`update auth.identities set identity_data=identity_data || '{"email_verified":true}' where user_id=$1`,[id(3)]);
  assert.equal(await claim(3),'EMAIL_AMBIGUOUS');
  await db.exec(`delete from trip_members where nickname is null; create unique index trip_members_email_unique on trip_members(lower(email)) where email is not null;`);
  assert.equal(await claim(3),'CLAIMED');assert.equal(await claim(3),'ALREADY_BOUND');
  assert.equal((await rows('select user_id from trip_members where id=$1',[id(23)]))[0].user_id,id(3));
  // Duplicate user bindings fail closed even with an admin role in one of the rows.
  await db.query('update trip_members set user_id=$1 where id=$2',[id(1),id(22)]);
  await as('authenticated',1,async()=>{assert.equal((await rows('select app_is_active_member() a,app_is_admin() b'))[0].a,false);assert.equal((await rows('select id from trips')).length,0);});
  await db.query('update trip_members set user_id=null where id=$1',[id(22)]);
});
test('postcheck/preflight execute; rerun is idempotent; default rollback stays locked and forward reapplies',async()=>{
  for(const f of ['preflight_readonly.sql','postcheck_readonly.sql']) await db.exec(await readFile(new URL(`../../supabase/hotfix/${f}`,import.meta.url),'utf8'));
  await db.exec(forward);
  assert.equal((await rows("select count(*)::int n from pg_tables where schemaname='public' and rowsecurity"))[0].n,13);
  const before=await rows('select id,pin,user_id from trip_members order by id');
  await db.exec(rollback);
  assert.equal((await rows("select has_sequence_privilege('authenticated','sequence_fixture.memo_default_sequence','UPDATE') granted"))[0].granted,false);
  assert.equal((await rows("select count(*)::int n from pg_tables where schemaname='public' and rowsecurity"))[0].n,13);
  await as('anon',null,async()=>{for(const t of tables) await denied(`select id from ${t}`);});
  await as('authenticated',999,()=>denied("select setval('public.legacy_sequence',900000)"));
  await db.exec(forward);
  assert.deepEqual(await rows('select id,pin,user_id from trip_members order by id'),before);
  await as('anon',null,()=>denied('select id from trips'));
});

test('helper ownership, volatility and search_path; TRUNCATE and future anon grants denied',async()=>{
  const helpers=await rows("select p.proname,p.prosecdef,p.provolatile,p.proconfig,r.rolname from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_roles r on r.oid=p.proowner where n.nspname='public' and p.proname like 'app_%'");
  assert.equal(helpers.length,11);
  for(const h of helpers) {
    assert.equal(h.prosecdef,h.proname!=='app_check_photo_reference');assert.equal(h.rolname,'postgres');assert.ok(h.proconfig.includes('search_path=""'));
    if(!['app_claim_member_by_verified_email','app_admin_update_member','app_check_photo_reference'].includes(h.proname)) assert.equal(h.provolatile,'s');
  }
  await as('authenticated',2,async()=>{for(const t of tables) await denied(`truncate ${t} cascade`);});
  await db.exec('create table public.future_fixture(id int); create sequence public.future_sequence; create function public.future_function() returns int language sql as $$select 1$$;');
  await as('anon',null,async()=>{await denied('select * from future_fixture');await denied("select nextval('future_sequence')");await denied('select future_function()');});
  await db.exec('drop table public.future_fixture; drop sequence public.future_sequence; drop function public.future_function();');
});
test('unknown owner-bypass views/RPCs stop the entire migration instead of silently leaving holes',async()=>{
  await db.exec('create view public.unknown_view as select id from public.trips');
  await assert.rejects(db.exec(forward),/HOTFIX_VIEW_REVIEW_REQUIRED/);await db.exec('rollback; drop view public.unknown_view;');
  await db.exec('create function public.app_unknown_bypass() returns int language sql security definer as $$select 1$$; grant execute on function public.app_unknown_bypass() to authenticated;');
  await assert.rejects(db.exec(forward),/HOTFIX_RPC_REVIEW_REQUIRED/);await db.exec('rollback; drop function public.app_unknown_bypass();');
  await as('anon',null,()=>denied('select id from trips'));
});


test('R3-3 confirmed email signup and unverified Google cannot claim; verified identities serialize one binding',async()=>{
  for(const n of [701,702,703,704]) await db.query('insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values($1,$2,now(),$3)',[id(n),'r3@example.test',{email_verified:true}]);
  await db.query("insert into trip_members(id,email) values($1,'R3@example.test')",[id(705)]);
  const claim=n=>as('authenticated',n,async()=>(await rows('select app_claim_member_by_verified_email() reason'))[0].reason);
  assert.equal(await claim(701),'EMAIL_UNVERIFIED');
  await db.query("insert into auth.identities values($1,'google',$2)",[id(702),{email:'r3@example.test',email_verified:false}]);
  assert.equal(await claim(702),'EMAIL_UNVERIFIED');
  await db.query("update trip_members set email=' R3@example.test ' where id=$1",[id(705)]);
  for(const n of [703,704]) await db.query("insert into auth.identities values($1,'google',$2)",[id(n),{email:'r3@example.test',email_verified:true}]);
  await db.query("update auth.users set email='unrelated@example.test',email_confirmed_at=null,raw_user_meta_data='{\"email_verified\":false}' where id=$1",[id(703)]);
  assert.equal(await claim(703),'CLAIMED');
  assert.equal(await claim(704),'MEMBER_BOUND');
  assert.equal(await claim(703),'ALREADY_BOUND');
  assert.equal((await rows('select user_id from trip_members where id=$1',[id(705)]))[0].user_id,id(703));
});

test('R3-5 legacy sequence UPDATE revoked; column-owned application sequences receive only USAGE',async()=>{
  await as('authenticated',999,async()=>{
    await denied("select setval('public.legacy_sequence',900000)");
    await denied("select nextval('public.legacy_sequence')");
    await denied("select setval('public.itinerary_owned_sequence',900000)");
    assert.equal(Number((await rows("select nextval('public.itinerary_owned_sequence') n"))[0].n),1);
  });
});

test('R3-6 global references include hidden cross-trip originals and thumbnail aliases without exposing rows',async()=>{
  const key=`trips/${id(40)}/day1/r3.JPG`;
  await db.query('insert into trip_photos(day,url,id,trip_id,is_storage,storage_path) values(1,$$$$,$1,$2,true,$3)',[id(710),id(40),key]);
  const shared=()=>as('authenticated',2,async()=>(await rows('select app_photo_object_shared($1) shared',[id(710)]))[0].shared);
  assert.equal(await shared(),false);
  for(const alias of [key,`trips/${id(40)}/day1/r3_thumb.webp`,`trips/${id(40)}/day1/r3.png`,`trips/${id(40)}/day1/r3.JpG`]) {
    // Historical cross-trip aliases predate the new write guard.
    await db.exec('alter table trip_photos disable trigger hotfix_photo_reference');
    try { await db.query('insert into trip_photos(day,url,id,trip_id,is_storage,storage_path) values(1,$$$$,$1,$2,true,$3)',[id(711),id(41),alias]); }
    finally { await db.exec('alter table trip_photos enable trigger hotfix_photo_reference'); }
    assert.equal(await shared(),true,alias);
    await as('authenticated',2,async()=>assert.equal((await rows('select id from trip_photos where id=$1',[id(711)])).length,0));
    await as('authenticated',2,()=>denied('select app_photo_object_shared($1)',[id(711)]));
    await db.query('delete from trip_photos where id=$1',[id(711)]);
  }
  // A row directly referencing a thumbnail also aliases every historical original extension.
  await db.query('update trip_photos set storage_path=$1 where id=$2',[`trips/${id(40)}/day1/r3_thumb.webp`,id(710)]);
  for(const alias of [`trips/${id(40)}/day1/r3.Mp4`,`trips/${id(40)}/day1/r3.MoV`]) {
    await db.exec('alter table trip_photos disable trigger hotfix_photo_reference');
    try { await db.query('insert into trip_photos(day,url,id,trip_id,is_storage,storage_path) values(1,$$$$,$1,$2,false,$3)',[id(711),id(41),alias]); }
    finally { await db.exec('alter table trip_photos enable trigger hotfix_photo_reference'); }
    assert.equal(await shared(),true,alias);
    await db.query('delete from trip_photos where id=$1',[id(711)]);
  }
  await as('authenticated',999,()=>denied('select app_photo_object_shared($1)',[id(710)]));
  await db.query('delete from trip_photos where id=$1',[id(710)]);
});

test('R3-2 covers require trip access, owner for destructive writes; legacy admin only and old/new UPDATE guarded',async()=>{
  await db.exec(storage);
  const a=`covers/${id(40)}/a.jpg`, b=`covers/${id(41)}/b.jpg`, legacy='covers/old.jpg';
  await db.query("insert into storage.objects values($1,'trip-covers',$2),($3,'trip-covers',$4),($5,'trip-covers',$2)",[a,id(2),b,id(2),legacy]);
  await as('authenticated',2,async()=>{
    await denied("insert into storage.objects values($1,'trip-covers',$2)",[`covers/${id(41)}/bad.jpg`,id(2)]);
    await denied("insert into storage.objects values('covers/not-uuid/file.jpg','trip-covers',auth.uid())");
    await rows("insert into storage.objects values($1,'trip-covers',auth.uid())",[`covers/${id(40)}/new.jpg`]);
    assert.equal((await rows('delete from storage.objects where name=$1 returning name',[b])).length,0);
    assert.equal((await rows('delete from storage.objects where name=$1 returning name',[legacy])).length,0);
    assert.equal((await rows('update storage.objects set name=name where name=$1 returning name',[b])).length,0);
    await denied('update storage.objects set name=$1 where name=$2',[`covers/${id(41)}/moved.jpg`,a]);
    assert.equal((await rows('update storage.objects set name=name where name=$1 returning name',[a])).length,1);
  });
  await as('anon',null,async()=>{
    await denied("insert into storage.objects values($1,'trip-covers',$2)",[`covers/${id(40)}/anon.jpg`,id(2)]);
    assert.equal((await rows('delete from storage.objects where name=$1 returning name',[a])).length,0);
  });
  await db.query('update storage.objects set owner=$1 where name=$2',[id(1),a]);
  await as('authenticated',2,async()=>assert.equal((await rows('delete from storage.objects where name=$1 returning name',[a])).length,0));
  await as('authenticated',1,async()=>assert.equal((await rows('delete from storage.objects where name=$1 returning name',[legacy])).length,1));
});

test('R3-1 forward then storage then rollback succeeds atomically and forward reapplies without CASCADE',async()=>{
  await db.exec(forward); await db.exec(storage);
  try { await db.exec(rollback); } catch(e) { await db.exec('rollback'); throw e; }
  assert.doesNotMatch(rollback,/drop\s+[^;]*\bcascade\b/i);
  await as('authenticated',999,()=>denied("select setval('public.legacy_sequence',900000)"));
  assert.equal((await rows("select count(*)::int n from pg_policies where schemaname='storage' and policyname like 'hotfix_cover_%'"))[0].n,0);
  await db.exec(forward); await db.exec(storage);
  await as('anon',null,()=>denied('select id from trips'));
});


test('R3-4 postcheck inventories publication replica identity and flags membership tables without altering it',async()=>{
  await db.exec('create publication supabase_realtime for table public.trip_members,public.groups,public.group_members,public.trip_itinerary;');
  const inventory=()=>rows("select tablename from pg_publication_tables where pubname='supabase_realtime' order by tablename");
  const before=await inventory();
  const sql=await readFile(new URL('../../supabase/hotfix/postcheck_readonly.sql',import.meta.url),'utf8');
  const results=await db.exec(sql);
  const report=results.find(r=>r.rows?.some(row=>'recommend_owner_removal' in row));
  assert.ok(report,'publication inventory must be present');
  assert.deepEqual(report.rows.filter(r=>r.recommend_owner_removal).map(r=>r.tablename).sort(),['group_members','groups','trip_members']);
  assert.deepEqual(report.rows.filter(r=>r.hotfix_realtime_removal_target).map(r=>r.tablename).sort(),['group_members','groups','trip_itinerary','trip_members']);
  assert.ok(report.rows.every(r=>r.replica_identity==='d'));
  for(const field of ['table_name','column_name','sequence_name','function_name']) {
    const reports=results.filter(r=>r.rows?.some(row=>field in row));
    assert.ok(reports.length,field);
    for(const role of ['anon','authenticated','PUBLIC']) assert.ok(reports.some(r=>r.rows.some(row=>row.role===role)),`${field}: ${role}`);
  }
  await db.exec(forward);
  assert.deepEqual(await inventory(),before);
  await db.exec('drop publication supabase_realtime;');
});


test('R4-1 member and admin can INSERT RETURNING trips without a same-table snapshot lookup', async()=>{
  for(const user of [2,1]) {
    await as('authenticated',user,async()=>{
      const [trip]=await rows('insert into trips(name,group_id) values($1,$2) returning id',['R4 synthetic',id(10)]);
      assert.ok(trip.id);
      assert.equal((await rows('delete from trips where id=$1 returning id',[trip.id])).length,1);
    });
  }
});

test('R4-1 INSERT RETURNING covers all 13 tables, including every app insert/select and ticket insert/update',async()=>{
  // Roll back fixtures so later historical row-count assertions remain independent.
  await db.exec('begin');
  try {
    for(const user of [1,2]) await as('authenticated',user,async()=>{
      assert.equal((await rows("insert into trips(name,group_id) values('R4 synthetic',$1) returning id",[id(10)])).length,1);
      if(user===1) {
        const [group]=await rows("insert into groups(name) values('R4 synthetic') returning id");
        const [member]=await rows("insert into trip_members(nickname) values('R4 synthetic') returning id,nickname,real_name,role,user_id,created_at");
        assert.ok(member.id);
        assert.equal((await rows('insert into group_members(group_id,member_id) values($1,$2) returning id',[group.id,member.id])).length,1);
      }
      // Existing parent: child SELECT checks must not re-read the newly inserted child.
      for(const t of children) {
        const ticket=t==='trip_member_ticket_status';
        const [extra, baseValues]=payload(t);
        const vals=['trip_accommodations','trip_journals'].includes(t) ? baseValues.replace(/,\d+,/,`,${800+user},`) : baseValues;
        const returning=t==='trip_memos'?'*':'id';
        assert.equal((await rows(`insert into ${t}(${ticket?'itinerary_id':'trip_id'}${extra}) values($1${vals}) returning ${returning}`,[ticket?id(50):id(40)])).length,1,t);
      }
      assert.equal((await rows("insert into wish_places(title,found_by) values('R4 synthetic',$1) returning id",[id(user===1?20:21)])).length,1);
      const [ticketRow]=await rows("insert into trip_member_ticket_status(itinerary_id,member_name) values($1,$2) returning id",[id(50),`R4 inserted ${user}`]);
      assert.ok(ticketRow.id);
      assert.equal((await rows('update trip_member_ticket_status set is_ready=true where id=$1 returning id',[ticketRow.id])).length,1);
    });
  } finally { await db.exec('rollback; reset role'); }
});

test('R4-2 malformed Google verification values fail closed without aborting valid identity claims',async()=>{
  for(const [index,value] of ['not-a-boolean',1,{},[],null,'yes','t','1',false].entries()) {
    const user=800+index;
    await db.query('insert into auth.users(id) values($1)',[id(user)]);
    await db.query("insert into auth.identities values($1,'google',$2)",[id(user),{email:'r4@example.test',email_verified:value}]);
    await as('authenticated',user,async()=>assert.equal((await rows('select app_claim_member_by_verified_email() reason'))[0].reason,'EMAIL_UNVERIFIED'));
  }
  await db.query("insert into trip_members(id,email) values($1,'r4@example.test')",[id(820)]);
  await db.query("insert into auth.identities values($1,'google',$2)",[id(800),{email:'r4@example.test',email_verified:'TRUE'}]);
  await as('authenticated',800,async()=>assert.equal((await rows('select app_claim_member_by_verified_email() reason'))[0].reason,'CLAIMED'));
});

test('R4-3 unowned default sequence permits INSERT but never SELECT or setval; unrelated sequence stays denied',async()=>{
  await as('authenticated',2,async()=>{
    const [row]=await rows("insert into trip_accommodations(name,trip_id) values('Demo stay',$1) returning id,day",[id(40)]);
    assert.ok(row.day>0);
    await rows('delete from trip_accommodations where id=$1',[row.id]);
    await denied("select setval('public.accommodation_default_sequence',99999)");
    await denied('select last_value from public.accommodation_default_sequence');
    await denied("select nextval('public.legacy_sequence')");
    const [memo]=await rows("insert into trip_memos(trip_id,content) values($1,'R4 synthetic') returning id,sort_order",[id(40)]);
    assert.ok(memo.sort_order>0);
    await rows('delete from trip_memos where id=$1',[memo.id]);
    await denied("select setval('sequence_fixture.memo_default_sequence',99999)");
    await denied('select last_value from sequence_fixture.memo_default_sequence');
  });
  for(const file of ['preflight_readonly.sql','postcheck_readonly.sql']) {
    const results=await db.exec(await readFile(new URL(`../../supabase/hotfix/${file}`,import.meta.url),'utf8'));
    assert.ok(results.some(result=>result.rows.some(row=>row.sequence_name==='accommodation_default_sequence' && row.table_name==='trip_accommodations' && row.column_name==='day' && row.dependency_kind==='default')),file);
    assert.ok(results.some(result=>result.rows.some(row=>row.sequence_schema==='sequence_fixture' && row.sequence_name==='memo_default_sequence' && row.table_name==='trip_memos' && row.dependency_kind==='default')),file);
  }
});

test('R4-4 photo writes reject cross-trip keys and prefix lookalikes while preserving valid, null and external rows',async()=>{
  const own=`trips/${id(40)}/day1/r4.jpg`;
  const hidden=`trips/${id(41)}/day1/r4.jpg`;
  const [other]=await rows('insert into trip_photos(day,url,trip_id,is_storage,storage_path) values(1,$$$$,$1,true,$2) returning id',[id(41),hidden]);
  await as('authenticated',2,async()=>{
    for(const key of [`trips/${id(41)}/day1/r4.jpg`,`trips/${id(40)}-suffix/r4.jpg`,'legacy/r4.jpg','']) {
      await denied('insert into trip_photos(day,url,trip_id,is_storage,storage_path) values(1,$$$$,$1,true,$2)',[id(40),key]);
      // A forged is_storage=false alone must not permit an arbitrary object key.
      await denied('insert into trip_photos(day,url,trip_id,is_storage,storage_path) values(1,$$$$,$1,false,$2)',[id(40),key]);
    }
    const [photo]=await rows('insert into trip_photos(day,url,trip_id,is_storage,storage_path) values(1,$$$$,$1,true,$2) returning id',[id(40),own]);
    await denied('update trip_photos set storage_path=$1 where id=$2',[`trips/${id(41)}/r4.jpg`,photo.id]);
    await denied('update trip_photos set trip_id=$1 where id=$2',[id(42),photo.id]);
    await denied('update trip_photos set is_storage=false,storage_path=$1 where id=$2',[hidden,photo.id]);
    assert.equal((await rows('select app_photo_object_shared($1) shared',[photo.id]))[0].shared,false);
    await rows('delete from trip_photos where id=$1',[photo.id]);
    for(const [isStorage,key] of [[true,null],[false,null],[false,'https://example.test/r4.jpg']]) {
      const [external]=await rows('insert into trip_photos(day,trip_id,is_storage,storage_path,url) values(1,$1,$2,$3,$4) returning id',[id(40),isStorage,key,'https://example.test/r4.jpg']);
      await rows('delete from trip_photos where id=$1',[external.id]);
    }
  });
  await rows('delete from trip_photos where id=$1',[other.id]);
});

// Historical R3 draft tests above retain their original fixture. Media tests below
// replace it with the exact owner-recorded eight-policy production baseline.
async function prepareMediaBaseline() {
  await db.exec(`drop policy if exists legacy_storage on storage.objects;
drop policy if exists hotfix_cover_insert on storage.objects;
drop policy if exists hotfix_cover_update on storage.objects;
drop policy if exists hotfix_cover_delete on storage.objects;
drop policy if exists hotfix_cover_guard_authenticated_insert on storage.objects;
drop policy if exists hotfix_cover_guard_authenticated_update on storage.objects;
drop policy if exists hotfix_cover_guard_authenticated_delete on storage.objects;
drop policy if exists hotfix_cover_guard_anon_insert on storage.objects;
drop policy if exists hotfix_cover_guard_anon_update on storage.objects;
drop policy if exists hotfix_cover_guard_anon_delete on storage.objects;
`);
  await db.exec(await readFile(new URL('../../supabase/migrations/'+productionStorageName,import.meta.url),'utf8'));
}

test('R5-1 reference integrity preserves legacy values, binds new covers and rejects Storage photo retargeting',async()=>{
  await db.exec('begin');
  try {
    // Synthetic legacy data predates the media triggers.
    const legacy='https://synthetic.supabase.co/storage/v1/object/public/trip-covers/legacy-a.jpg';
    const otherLegacy='https://synthetic.supabase.co/storage/v1/object/public/trip-covers/legacy-b.jpg';
    await db.query('update public.trips set cover_url=$1 where id=$2',[legacy,id(40)]);
    await db.query('update public.trips set cover_url=$1 where id=$2',[otherLegacy,id(41)]);
    const [photo]=await rows('insert into public.trip_photos(day,trip_id,url,is_storage) values(1,$1,$2,false) returning id',[id(40),'https://synthetic.supabase.co/storage/v1/object/public/trip-photos/legacy-a.jpg']);
    await db.exec('alter table storage.objects add column id uuid default gen_random_uuid()');
    await prepareMediaBaseline();
    const media=await readFile(new URL('../../supabase/hotfix/20261225000200_storage_media_policies.sql',import.meta.url),'utf8');
    await db.exec(media);
    const reject=async(q,args,reason)=>{
      // Failed statements in this enclosing transaction require a savepoint.
      await db.exec('savepoint rejected_reference');
      await assert.rejects(db.query(q,args),e=>e.code==='42501' && e.message.includes(reason));
      await db.exec('rollback to rejected_reference');
    };
    await as('authenticated',2,async()=>{
      assert.equal((await rows('update public.trips set cover_url=cover_url,name=name where id=$1 returning id',[id(40)])).length,1);
      const own=`covers/${id(40)}/${id(900)}.jpg`;
      for(const value of [`covers/${id(41)}/${id(900)}.jpg`,otherLegacy,
        `https://synthetic.supabase.co/storage/v1/object/public/trip-covers/${own}`,
        `covers/${id(40)}/not-a-uuid.jpg`,`covers/${id(40)}/${id(900)}.svg`,
        `covers/${id(40)}/${id(900)}.jpg?token=synthetic`, '']) {
        await reject('update public.trips set cover_url=$1 where id=$2',[value,id(40)],'HOTFIX_COVER_REFERENCE_INVALID');
        await reject('insert into public.trips(id,name,group_id,cover_url) values($1,$2,$3,$4)',[id(901),'Synthetic',id(10),value],'HOTFIX_COVER_REFERENCE_INVALID');
      }
      for(const ext of ['jpg','jpeg','png','webp','gif']) await rows('update public.trips set cover_url=$1 where id=$2',[`covers/${id(40)}/${id(900)}.${ext}`,id(40)]);
      await rows('update public.trips set cover_url=null where id=$1',[id(40)]);
      await rows('insert into public.trips(id,name,group_id,cover_url) values($1,$2,$3,$4)',[id(901),'Synthetic',id(10),`covers/${id(901)}/${id(900)}.webp`]);
      await rows('insert into public.trips(name,group_id) values($1,$2)',['Synthetic default id',id(10)]);
      assert.equal((await rows('update public.trip_photos set url=url where id=$1 returning id',[photo.id])).length,1);
      for(const value of ['trip-photos/legacy-b.jpg','legacy-b.jpg','legacy/b.jpg',
        'https://synthetic.supabase.co/storage/v1/object/public/trip-photos/legacy-b.jpg',
        'https://synthetic.supabase.co/storage/v1/object/sign/trip-photos/legacy-b.jpg?token=synthetic',
        'https://synthetic.supabase.test/storage/v1/object/public/trip-photos/legacy-b.jpg']) {
        await reject('update public.trip_photos set url=$1 where id=$2',[value,photo.id],'HOTFIX_PHOTO_STORAGE_REFERENCE_FORBIDDEN');
        await reject('insert into public.trip_photos(day,trip_id,url,is_storage) values(1,$1,$2,false)',[id(40),value],'HOTFIX_PHOTO_STORAGE_REFERENCE_FORBIDDEN');
      }
      await rows('update public.trip_photos set url=$1 where id=$2',['https://images.example.test/photo.jpg',photo.id]);
      await rows('insert into public.trip_photos(day,trip_id,url,is_storage) values(1,$1,$2,false)',[id(40),'http://images.example.test/photo.jpg']);
      await rows('insert into public.trip_photos(day,trip_id,url,is_storage,storage_path) values(1,$1,$2,true,$3)',[id(40),'',`trips/${id(40)}/day1/r5.jpg`]);
      await rows('insert into public.trip_photos(day,trip_id,url,is_storage) values(1,$1,$$$$,false)',[id(40)]);
      // R4-4 still rejects an external URL when marked as an R2 storage key.
      await reject('insert into public.trip_photos(day,trip_id,url,is_storage,storage_path) values(1,$1,$2,true,$2)',[id(40),'https://images.example.test/photo.jpg'],'HOTFIX_PHOTO_PATH_INVALID');
    });
    await as('authenticated',1,async()=>{
      await rows('update public.trips set cover_url=$1 where id=$2',[otherLegacy,id(40)]);
      await rows('insert into public.trips(name,cover_url) values($1,$2)',['Synthetic admin',otherLegacy]);
      await rows('update public.trip_photos set url=$1 where id=$2',['https://synthetic.supabase.co/storage/v1/object/public/trip-photos/legacy-b.jpg',photo.id]);
      await rows('insert into public.trip_photos(day,trip_id,url,is_storage) values(1,$1,$2,false)',[id(40),'trip-photos/legacy-b.jpg']);
    });
    const triggers=await rows("select t.tgname,p.prosecdef,p.proconfig from pg_catalog.pg_trigger t join pg_catalog.pg_proc p on p.oid=t.tgfoid where t.tgname in ('hotfix_cover_reference','hotfix_photo_reference')");
    assert.equal(triggers.length,2);
    for(const trigger of triggers) {assert.equal(trigger.prosecdef,false);assert.ok(trigger.proconfig.includes('search_path=""'));}
  } finally {await db.exec('rollback; reset role');}
});

// Seed before the guard, exactly as historical rows existed before the hotfix.
async function legacyPhoto() {
  await db.exec('alter table trip_photos disable trigger hotfix_photo_reference');
  try {
    return (await rows('insert into trip_photos(day,url,trip_id,is_storage,storage_path) values(1,$$$$,$1,true,$2) returning id',
      [id(40),'legacy/old-photo.JPG']))[0];
  } finally { await db.exec('alter table trip_photos enable trigger hotfix_photo_reference'); }
}

test('R6-1 legacy photo row can update non-media fields',async()=>{
  const photo=await legacyPhoto();
  try {
    await as('authenticated',2,async()=>{
      const [updated]=await rows('update trip_photos set day=3,storage_path=storage_path where id=$1 returning day,storage_path,is_storage',[photo.id]);
      assert.deepEqual(updated,{day:3,storage_path:'legacy/old-photo.JPG',is_storage:true});
    });
    // The media replacement must keep the same compatibility behavior.
    await db.exec('begin');
    try {
      await db.exec('alter table storage.objects add column id uuid default gen_random_uuid()');
      await prepareMediaBaseline();
      await db.exec(await readFile(new URL('../../supabase/hotfix/20261225000200_storage_media_policies.sql',import.meta.url),'utf8'));
      await as('authenticated',2,async()=>{
        assert.equal((await rows('update trip_photos set day=4 where id=$1 returning day',[photo.id]))[0].day,4);
      });
    } finally { await db.exec('rollback; reset role'); }
  } finally { await rows('delete from trip_photos where id=$1',[photo.id]); }
});

test('R6-1 legacy storage_path cannot be changed to another trip prefix',async()=>{
  // Check both the core guard and the media replacement, including early-return bypasses.
  for(const media of [false,true]) {
    const photo=await legacyPhoto();
    await db.exec('begin');
    try {
      if(media) {
        await db.exec('alter table storage.objects add column id uuid default gen_random_uuid()');
      await prepareMediaBaseline();
        await db.exec(await readFile(new URL('../../supabase/hotfix/20261225000200_storage_media_policies.sql',import.meta.url),'utf8'));
      }
      await as('authenticated',2,async()=>{
        for(const [sql,args] of [
          ['update trip_photos set storage_path=$1 where id=$2',[`trips/${id(41)}/day1/stolen.jpg`,photo.id]],
          ['update trip_photos set storage_path=$1 where id=$2',['legacy/another.jpg',photo.id]],
          ['update trip_photos set is_storage=false where id=$1',[photo.id]],
          ['update trip_photos set trip_id=$1 where id=$2',[id(42),photo.id]],
          ['update trip_photos set is_storage=false,storage_path=$1 where id=$2',[`trips/${id(41)}/day1/stolen.jpg`,photo.id]],
        ]) {
          await db.exec('savepoint rejected_path');
          await assert.rejects(db.query(sql,args),e=>e.code==='42501' && e.message==='HOTFIX_PHOTO_PATH_INVALID');
          await db.exec('rollback to rejected_path');
        }
        await rows('update trip_photos set storage_path=$1 where id=$2',[`trips/${id(40)}/day1/replacement.jpg`,photo.id]);
        // External values cannot be turned into R2 keys by flipping only the flag.
        await rows('update trip_photos set is_storage=false,storage_path=$1 where id=$2',['https://images.example.test/photo.jpg',photo.id]);
        await db.exec('savepoint rejected_flip');
        await assert.rejects(db.query('update trip_photos set is_storage=true where id=$1',[photo.id]),e=>e.code==='42501');
        await db.exec('rollback to rejected_flip');
      });
    } finally {
      await db.exec('rollback; reset role');
      await rows('delete from trip_photos where id=$1',[photo.id]);
    }
  }
});
