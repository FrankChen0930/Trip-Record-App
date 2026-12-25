import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bootstrap } from './bootstrap.mjs';
const sql = name => readFile(new URL(`../../supabase/hotfix/${name}`, import.meta.url), 'utf8');
const h1 = '20261225000100_hotfix_rls';
const cleanup = '20261225000500_legacy_anon_policy_cleanup';
const ticket = '20261225000600_ticket_status_unique';
const legacy = ['trip_expenses','trip_itinerary','trip_member_ticket_status','trip_members','trip_photos','trips'];
async function fixture(fn) {
  const db = await bootstrap();
  try {
    await db.exec(`grant usage on schema public,auth to anon,authenticated;
      grant all on all tables in schema public to anon,authenticated;
      create table auth.identities(user_id uuid,provider text,identity_data jsonb);
      create or replace function auth.uid() returns uuid language sql stable as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;`);
    await fn(db);
  } finally { await db.close(); }
}
async function reject(db, text, pattern) {
  await assert.rejects(db.exec(text),pattern); await db.exec('rollback');
}
async function count(db, query) { return (await db.query(query)).rows[0].n; }
test('RC8 cleanup requires core, checks each fingerprint before any drop, keeps unknown policies; rollback fenced', async()=>fixture(async db=>{
  const forward=await sql(`${cleanup}.sql`), rollback=await sql(`${cleanup}.rollback.sql`);
  await reject(db,forward,/CORE_HOTFIX_REQUIRED/);
  await db.exec(await sql(`${h1}.sql`));
  for(const t of legacy) {
    await db.exec(`alter policy ${t} on ${t} using(false)`);
    await reject(db,forward,/LEGACY_ANON_POLICY_DRIFT/);
    assert.equal(await count(db,"select count(*)::int n from pg_policies where policyname=tablename and schemaname='public'"),6);
    await db.exec(`alter policy ${t} on ${t} using(true)`);
  }
  await db.exec('drop policy trips on trips');
  await reject(db,forward,/LEGACY_ANON_POLICY_DRIFT/);
  await db.exec('create policy trips on trips to anon using(true) with check(true); create policy demo_unknown on trips to authenticated using(true)');
  await db.exec(forward);
  assert.equal(await count(db,"select count(*)::int n from pg_policies where policyname=tablename and schemaname='public'"),0);
  assert.equal(await count(db,"select count(*)::int n from pg_policies where policyname='demo_unknown'"),1);
  await db.exec('grant select on trips to anon');
  await reject(db,rollback,/LEGACY_ANON_RESTORE_UNSAFE/);
  await db.exec('revoke select on trips from anon; grant select(name) on trips to anon');
  await reject(db,rollback,/LEGACY_ANON_COLUMN_ACL_UNSAFE/);
  await db.exec('revoke select(name) on trips from anon; alter policy hotfix_guard_anon on trips using(true)');
  await reject(db,rollback,/LEGACY_ANON_RESTORE_UNSAFE/);
  await db.exec('alter policy hotfix_guard_anon on trips using(false)');
  await db.exec(rollback);
  assert.equal(await count(db,"select count(*)::int n from pg_policies where policyname=tablename and schemaname='public' and roles=array['anon']::name[] and permissive='PERMISSIVE' and cmd='ALL' and qual='true' and with_check='true'"),6);
  await db.exec('set role anon');
  for(const t of legacy) await assert.rejects(db.query(`select id from ${t}`),e=>e.code==='42501');
  await db.exec('reset role');
}));
test('RC8 default rollback remains locked; legacy ACL restore requires explicit setting and restores original grants',async()=>fixture(async db=>{
  await db.exec('create sequence public.demo_acl_sequence; grant all on sequence public.demo_acl_sequence to authenticated');
  await db.exec(await sql(`${h1}.sql`));
  await db.exec(await sql(`${h1}.rollback.sql`));
  assert.equal(await count(db,"select count(*)::int n from pg_tables where schemaname='public' and rowsecurity"),13);
  assert.equal((await db.query("select has_table_privilege('anon','trips','SELECT,INSERT,UPDATE,DELETE') a")).rows[0].a,false);
  await db.exec('set role authenticated');
  await assert.rejects(db.query('select id from trips'),e=>e.code==='42501'); await db.exec('reset role');
  assert.equal((await db.query("select has_sequence_privilege('authenticated','public.demo_acl_sequence','UPDATE') a")).rows[0].a,false);
  const restore=await sql(`${h1}.rollback_legacy_acl.sql`);
  await reject(db,restore,/LEGACY_ACL_RESTORE_CONFIRMATION_REQUIRED/);
  await db.exec("set app.hotfix_confirm_legacy_restore='I_UNDERSTAND_ANON_REOPEN'");
  await db.exec(restore);
  assert.equal((await db.query("select has_sequence_privilege('authenticated','public.demo_acl_sequence','UPDATE') a")).rows[0].a,true);
  await db.exec('set role authenticated'); await db.query("select setval('public.demo_acl_sequence',900)"); await db.exec('reset role');
  assert.equal((await db.query("select has_table_privilege('anon','trips','SELECT,INSERT,UPDATE,DELETE') a")).rows[0].a,true);
  await db.exec('set role anon'); assert.equal(await count(db,'select count(*)::int n from trips'),3); await db.exec('reset role');
  await db.exec(await sql(`${h1}.sql`));
}));
test('RC8 UUID defaults in extensions and public remain executable only as needed; legacy ACL restored exactly',async()=>fixture(async db=>{
  await db.exec(`create function public.uuid_generate_v4() returns uuid language sql as $$ select gen_random_uuid() $$;
    revoke all on function public.uuid_generate_v4() from authenticated;
    alter table trip_accommodations alter column id set default public.uuid_generate_v4();`);
  await db.exec(await sql(`${h1}.sql`));
  await db.exec('set role authenticated');
  const result=await db.query("insert into trip_accommodations(trip_id,day,name) select id,66,'Demo stay' from trips limit 1 returning id");
  assert.equal(result.rows.length,1);
  await db.exec('reset role');
  assert.equal((await db.query("select has_function_privilege('anon','public.uuid_generate_v4()','EXECUTE') a")).rows[0].a,false);
  await db.exec("set app.hotfix_confirm_legacy_restore='I_UNDERSTAND_ANON_REOPEN'");
  await db.exec(await sql(`${h1}.rollback_legacy_acl.sql`));
  assert.equal((await db.query("select has_function_privilege('authenticated','public.uuid_generate_v4()','EXECUTE') a")).rows[0].a,true); // original PUBLIC EXECUTE
  assert.equal(await count(db,"select count(*)::int n from pg_proc p cross join lateral aclexplode(p.proacl) a where p.oid='public.uuid_generate_v4()'::regprocedure and a.grantee=(select oid from pg_roles where rolname='authenticated')"),0);
}));
test('RC8 admin binding normalizes email and rejects blank/unknown roles without writes',async()=>fixture(async db=>{
  await db.exec(await sql(`${h1}.sql`));
  await db.exec('set role authenticated');
  for(const [email,role] of [['demo@example.test','owner'],['demo@example.test',null],['  ','member']])
    await assert.rejects(db.query('select app_admin_update_member($1,$2,$3,null)',['00000000-0000-4000-8000-000000000023',email,role]),e=>e.code==='22023');
  await db.query('select app_admin_update_member($1,$2,$3,null)',['00000000-0000-4000-8000-000000000023',' DEMO@EXAMPLE.TEST ','member']);
  await db.exec('reset role');
  assert.equal((await db.query("select email from trip_members where id='00000000-0000-4000-8000-000000000023'")).rows[0].email,'demo@example.test');
}));
test('RC8 ticket index aborts on duplicates, never repairs data, serializes checked creation; rollback restores legacy shape',async()=>fixture(async db=>{
  const f=await sql(`${ticket}.sql`);
  await db.exec("insert into trip_member_ticket_status(itinerary_id,member_name) select itinerary_id,member_name from trip_member_ticket_status limit 1");
  await reject(db,f,/TICKET_PAIR_DUPLICATES/);
  assert.equal(await count(db,'select count(*)::int n from trip_member_ticket_status'),3);
  await db.exec("delete from trip_member_ticket_status where id not in ('00000000-0000-4000-8000-000000000070','00000000-0000-4000-8000-000000000071')");
  await db.exec(f);
  const duplicate="insert into trip_member_ticket_status(itinerary_id,member_name) select itinerary_id,member_name from trip_member_ticket_status limit 1";
  await assert.rejects(db.exec(duplicate),e=>e.code==='23505');
  await db.exec(await sql(`${ticket}.rollback.sql`)); await db.exec(duplicate);
  assert.equal(await count(db,'select count(*)::int n from trip_member_ticket_status'),3);
}));
test('RC8 production Realtime subset forward/rollback',async()=>fixture(async db=>{
  const members=async()=> (await db.query("select tablename from pg_publication_tables where pubname='supabase_realtime' order by tablename")).rows.map(r=>r.tablename);
  await db.exec('create publication supabase_realtime for table public.trip_itinerary');
  await db.exec(await sql(`${h1}.sql`));
  await db.exec(await sql('20261225000400_realtime_publication.sql')); assert.deepEqual(await members(),[]);
  await db.exec(await sql('20261225000400_realtime_publication.rollback.sql')); assert.deepEqual(await members(),['trip_itinerary']);
  await db.exec(await sql(`${h1}.rollback.sql`));
}));
test('RC8 urgent script before core removes only itinerary idempotently and restores exactly it',async()=>fixture(async db=>{
  const members=async()=> (await db.query("select tablename from pg_publication_tables where pubname='supabase_realtime' order by tablename")).rows.map(r=>r.tablename);
  await db.exec('create publication supabase_realtime for table public.trip_itinerary,public.groups');
  const urgent=await sql('realtime_drop_trip_itinerary_only.sql');
  await db.exec(urgent); await db.exec(urgent); assert.deepEqual(await members(),['groups']);
  assert.equal((await db.query('select was_published from app_hotfix_realtime_urgent.snapshot')).rows[0].was_published,true);
  await db.exec(await sql('realtime_drop_trip_itinerary_only.rollback.sql'));
  await db.exec(await sql('realtime_drop_trip_itinerary_only.rollback.sql')); assert.deepEqual(await members(),['groups','trip_itinerary']);
}));
test('RC8 restrictive anonymous guards deny all 13 tables even after accidental table re-grants',async()=>fixture(async db=>{
  await db.exec(await sql(`${h1}.sql`));
  const tables=(await db.query("select tablename from pg_tables where schemaname='public'")).rows.map(r=>r.tablename);
  assert.equal(tables.length,13);
  await db.exec('grant all on all tables in schema public to anon; set role anon');
  for(const t of tables){
    assert.equal((await db.query(`select id from ${t}`)).rows.length,0,t);
    assert.equal((await db.query(`update ${t} set id=id returning id`)).rows.length,0,t);
    assert.equal((await db.query(`delete from ${t} returning id`)).rows.length,0,t);
    const inserts={
      groups:"insert into groups(name) values('Demo group')",
      trips:"insert into trips(name) values('Demo trip')",
      trip_members:"insert into trip_members(nickname) values('Demo member')",
      group_members:"insert into group_members default values",
      trip_itinerary:"insert into trip_itinerary(trip_id,day,location) values('00000000-0000-4000-8000-000000000040',88,'Demo activity')",
      trip_accommodations:"insert into trip_accommodations(day,name) values(88,'Demo stay')",
      trip_photos:"insert into trip_photos(day,url) values(1,'')",
      trip_member_ticket_status:"insert into trip_member_ticket_status(member_name) values('Demo member')",
      trip_expenses:"insert into trip_expenses(item_name,amount,payer,participants) values('Demo expense',0,'Demo',array['Demo'])",
      trip_bucket_list:"insert into trip_bucket_list(category,title) values('note','Demo bucket')",
      trip_memos:"insert into trip_memos(content) values('Demo memo')",
      trip_journals:"insert into trip_journals(day,content) values(88,'Demo journal')",
      wish_places:"insert into wish_places(title) values('Demo wish')",
    };
    await assert.rejects(db.query(inserts[t]),e=>e.code==='42501');
  }
  await db.exec('reset role');
}));

const urgentName = 'realtime_drop_trip_itinerary_only';
const realtimeName = '20261225000400_realtime_publication';
const realtimeTables = async db => (await db.query("select tablename from pg_publication_tables where pubname='supabase_realtime' order by tablename")).rows.map(r => r.tablename);
async function noticeExec(db, name, expected) {
  const notices = [];
  await db.exec(await sql(name), { onNotice: n => notices.push(n.message) });
  assert.ok(notices.includes(expected), `expected NOTICE ${expected}; got ${notices}`);
}
test('RC8 urgent Dashboard removal without snapshot safely records false and never republishes', async()=>fixture(async db=>{
  await db.exec('create publication supabase_realtime for table public.trip_itinerary,public.groups; alter publication supabase_realtime drop table public.trip_itinerary');
  await reject(db,await sql(`${urgentName}.rollback.sql`),/REALTIME_RESTORE_SNAPSHOT_REQUIRED/);
  for (let i=0;i<2;i++) await noticeExec(db,`${urgentName}.sql`,'REALTIME_ALREADY_UNPUBLISHED');
  assert.deepEqual((await db.query('select was_published from app_hotfix_realtime_urgent.snapshot')).rows,[{was_published:false}]);
  await db.exec(await sql(`${urgentName}.rollback.sql`));
  assert.deepEqual(await realtimeTables(db),['groups']);
}));
test('RC8 urgent absent publication safely records absence and rollback never creates it; later OID is drift', async()=>fixture(async db=>{
  for (let i=0;i<2;i++) await noticeExec(db,`${urgentName}.sql`,'REALTIME_PUBLICATION_ABSENT');
  assert.deepEqual((await db.query('select publication_oid,was_published from app_hotfix_realtime_urgent.snapshot')).rows,[{publication_oid:null,was_published:false}]);
  await db.exec(await sql(`${urgentName}.rollback.sql`));
  assert.equal(await count(db,"select count(*)::int n from pg_publication where pubname='supabase_realtime'"),0);
  await db.exec('create publication supabase_realtime for table public.trip_itinerary');
  for (const suffix of ['.sql','.rollback.sql']) await reject(db,await sql(urgentName+suffix),/REALTIME_PUBLICATION_DRIFT/);
}));
for (const scope of ['for all tables','for tables in schema public']) {
  test(`RC8 urgent rejects ${scope} without a snapshot or membership changes`,async()=>fixture(async db=>{
    await db.exec(`create publication supabase_realtime ${scope}`);
    const before=await realtimeTables(db);
    await reject(db,await sql(`${urgentName}.sql`),/REALTIME_PUBLICATION_SCOPE_REVIEW_REQUIRED/);
    assert.deepEqual(await realtimeTables(db),before);
    assert.equal((await db.query("select to_regclass('app_hotfix_realtime_urgent.snapshot') s")).rows[0].s,null);
  }));
}
test('RC8 urgent rejects replaced publication OID in forward and rollback',async()=>fixture(async db=>{
  await db.exec('create publication supabase_realtime for table public.trip_itinerary');
  await db.exec(await sql(`${urgentName}.sql`));
  await db.exec('drop publication supabase_realtime; create publication supabase_realtime for table public.groups');
  for (const suffix of ['.sql','.rollback.sql']) await reject(db,await sql(urgentName+suffix),/REALTIME_PUBLICATION_DRIFT/);
  assert.deepEqual(await realtimeTables(db),['groups']);
}));
test('RC8 urgent then core then 00400 rollback never republishes itinerary; urgent rollback is fenced by retained 00400 snapshot',async()=>fixture(async db=>{
  await db.exec('create publication supabase_realtime for table public.trip_itinerary,public.groups');
  await db.exec(await sql(`${urgentName}.sql`));
  await db.exec(await sql(`${h1}.sql`));
  await db.exec(await sql(`${realtimeName}.sql`));
  await reject(db,await sql(`${urgentName}.rollback.sql`),/REALTIME_00400_SNAPSHOT_ACTIVE/);
  assert.deepEqual(await realtimeTables(db),[]);
  await db.exec(await sql(`${realtimeName}.rollback.sql`));
  assert.deepEqual(await realtimeTables(db),['groups']);
  await reject(db,await sql(`${urgentName}.rollback.sql`),/REALTIME_00400_SNAPSHOT_ACTIVE/);
  assert.deepEqual(await realtimeTables(db),['groups']);
}));
