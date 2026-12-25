/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. In-memory PostgreSQL only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
async function database(beforeDraft?: (db: PGlite) => Promise<void>) {
  const db = new PGlite({ extensions: { uuid_ossp } });
  try {
    await db.exec(`create schema extensions; create extension "uuid-ossp" with schema extensions;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('phase1.test_uid',true),'')::uuid $$;
      create role anon; create role authenticated; create role service_role;
      grant usage on schema auth,public to authenticated; grant execute on function auth.uid() to authenticated;`);
    await db.exec(await readFile(new URL('../../supabase/migrations/20261224000000_baseline_inferred.sql', import.meta.url), 'utf8'));
    const legacyPolicies = ['trip_expenses','trip_itinerary','trip_member_ticket_status','trip_members','trip_photos','trips'];
    const draft = await readFile(new URL('../../supabase/drafts/phase1/001_permission_model.sql', import.meta.url), 'utf8');
    await assert.rejects(db.exec(draft), /phase1_unexpected_policies/);
    await db.exec('rollback');
    const policies = await db.query<{ tablename: string; policyname: string; permissive: string; roles: string[]; cmd: string; qual: string; with_check: string }>(
      "select tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies where schemaname='public' order by tablename");
    assert.deepEqual(policies.rows.map(p => p.tablename), legacyPolicies);
    for (const policy of policies.rows) {
      assert.deepEqual(policy, { tablename: policy.tablename, policyname: policy.tablename, permissive: 'PERMISSIVE', roles: ['anon'], cmd: 'ALL', qual: 'true', with_check: 'true' });
      await db.exec('drop policy "' + policy.policyname + '" on public."' + policy.tablename + '"');
    }
    await beforeDraft?.(db);
    await db.exec(await readFile(new URL('../../supabase/drafts/phase1/001_permission_model.sql', import.meta.url), 'utf8'));
    await db.exec(`insert into auth.users(id) values ('${id(1)}'),('${id(2)}'),('${id(3)}'),('${id(4)}');
      insert into public.platform_accounts(id) select id from auth.users;
      insert into public.trip_members(id,nickname,user_id,status,platform_role) values
      ('${id(11)}','Alice','${id(1)}','active','member'),('${id(12)}','Bob','${id(2)}','active','member'),
      ('${id(13)}','Owner','${id(3)}','active','owner'),('${id(14)}','Pending','${id(4)}','unbound','member');
      insert into public.groups(id,name) values ('${id(20)}','示範群');
      insert into public.group_members(group_id,member_id) values ('${id(20)}','${id(11)}'),('${id(20)}','${id(12)}');
      begin;
      insert into public.trips(id,name,group_id,organizer_member_id,visibility) values
      ('${id(30)}','示範分享','${id(20)}','${id(11)}','group_shared'),('${id(31)}','示範私人','${id(20)}','${id(11)}','private'),('${id(32)}','示範有限','${id(20)}','${id(11)}','limited');
      insert into public.trip_participants(trip_id,member_id,kind) values ('${id(30)}','${id(11)}','group_member'),('${id(31)}','${id(11)}','group_member'),('${id(32)}','${id(11)}','group_member');
      commit;
      insert into public.trip_shared_content(trip_id) values ('${id(30)}'),('${id(31)}'),('${id(32)}');
      insert into public.trip_itinerary(day,trip_id,location,note) values (1,'${id(30)}','示範景點','private synthetic note');
      insert into public.trip_expenses(item_name,participants,trip_id,payer,amount) values ('合成帳目',array['Alice'],'${id(30)}','Alice',0);
      insert into public.wish_places(title) values ('示範未歸屬收藏');
      insert into public.invitations(id,group_id,trip_id,target,mode,max_uses,token_hash,expires_at,created_by_member_id) values
      ('${id(40)}','${id(20)}','${id(30)}','group_trip','quick',1,repeat('a',64),'2027-01-17T00:00:00Z','${id(13)}');
      insert into public.invite_applications(id,invitation_id,account_id,member_id) values ('${id(50)}','${id(40)}','${id(4)}','${id(14)}');`);
    return db;
  } catch (error) { await db.close(); throw error; }
}
async function login(db: PGlite, account: number) { await db.exec(`reset role; select set_config('phase1.test_uid','${id(account)}',false); set role authenticated;`); }
async function count(db: PGlite, table: string) { return (await db.query<{ count: number }>(`select count(*)::int as count from public.${table}`)).rows[0].count; }
test('A07 A11 SQL draft loads on inferred baseline; all app tables RLS and pinned helpers; no role mutations', async () => {
  const db = await database();
  try {
    assert.equal((await db.query<{ count: number }>(`select count(*)::int as count from pg_tables where schemaname='public' and not rowsecurity`)).rows[0].count, 0);
    const functions = await db.query<{ proconfig: string[] }>(`select proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef`);
    assert.ok(functions.rows.length >= 8);
    assert.ok(functions.rows.every(f => f.proconfig.some(c => c.startsWith('search_path='))));
    await login(db, 1);
    await assert.rejects(db.exec(`update public.trip_members set platform_role='owner' where id='${id(11)}'`), /permission denied/);
    await assert.rejects(db.exec(`insert into public.groups(name) values ('示範越權')`), /permission denied/);
    await assert.rejects(db.exec(`select public.phase1_reserve_invite('${id(40)}','${id(1)}','${id(11)}',0,0,'2027-01-10')`), /permission denied/);
  } finally { await db.close(); }
});
test('A02 A05 A08 SQL spectators get shared projection and summary only; Owner has normal private visibility', async () => {
  const db = await database();
  try {
    await login(db, 2);
    assert.equal(await count(db, 'trips'), 0); assert.equal(await count(db, 'trip_itinerary'), 0); assert.equal(await count(db, 'trip_expenses'), 0);
    assert.equal(await count(db, 'trip_shared_content'), 1); assert.equal(await count(db, 'wish_places'), 0);
    assert.equal((await db.query('select * from public.phase1_trip_summaries()')).rows.length, 2);
    await login(db, 3); assert.equal((await db.query('select * from public.phase1_trip_summaries()')).rows.length, 0);
    await login(db, 1); assert.equal(await count(db, 'trips'), 3); assert.equal(await count(db, 'trip_expenses'), 1);
    await db.exec(`reset role; update public.platform_accounts set suspended=true where id='${id(1)}'`);
    await login(db, 1); assert.equal(await count(db, 'trips'), 0); assert.equal(await count(db, 'trip_shared_content'), 0);
    await db.exec('reset role; set role anon');
    await assert.rejects(db.query('select * from public.trips'), /permission denied/);
  } finally { await db.close(); }
});
test('A02 SQL pending applicant sees only own status columns; suspension removes status read', async () => {
  const db = await database();
  try {
    await login(db, 4);
    assert.equal((await db.query('select id,status,created_at from public.invite_applications')).rows.length, 1);
    await assert.rejects(db.query('select * from public.invite_applications'), /permission denied/);
    assert.equal(await count(db, 'trip_shared_content'), 0);
    await db.exec(`reset role; update public.platform_accounts set suspended=true where id='${id(4)}'`);
    await login(db, 4); assert.equal((await db.query('select id,status from public.invite_applications')).rows.length, 0);
  } finally { await db.close(); }
});
test('A03 A12 SQL last-seat CAS rejects stale version and duplicate receipt; no partial group_trip commit', async () => {
  const db = await database();
  try {
    // Reserving for Pending without the group+trip relations cannot commit.
    await assert.rejects(db.exec(`begin; select public.phase1_reserve_invite('${id(40)}','${id(4)}','${id(14)}',0,0,'2027-01-10'); commit;`), /phase1_missing_group_relation/);
    await db.exec('rollback');
    assert.equal((await db.query<{ used_count: number }>(`select used_count from public.invitations where id='${id(40)}'`)).rows[0].used_count, 0);
    await db.exec(`begin;
      select public.phase1_reserve_invite('${id(40)}','${id(2)}','${id(12)}',0,0,'2027-01-10');
      insert into public.trip_participants(trip_id,member_id,kind) values ('${id(30)}','${id(12)}','group_member'); commit;`);
    const stale = await db.query<{ ok: boolean }>(`select public.phase1_reserve_invite('${id(40)}','${id(4)}','${id(14)}',0,0,'2027-01-10') as ok`);
    assert.equal(stale.rows[0].ok, false);
    const repeat = await db.query<{ ok: boolean }>(`select public.phase1_reserve_invite('${id(40)}','${id(2)}','${id(12)}',1,1,'2027-01-10') as ok`);
    assert.equal(repeat.rows[0].ok, false);
    assert.equal(await count(db, 'invitation_receipts'), 1);
  } finally { await db.close(); }
});
test('A03 SQL reservation refuses expired/revoked invites and approval invariant rolls back seats', async () => {
  const db = await database();
  try {
    const expired = await db.query<{ ok: boolean }>(`select public.phase1_reserve_invite('${id(40)}','${id(1)}','${id(11)}',0,0,'2027-01-18') as ok`);
    assert.equal(expired.rows[0].ok, false);
    await db.exec(`update public.invitations set mode='review' where id='${id(40)}'`);
    await assert.rejects(db.exec(`begin; select public.phase1_reserve_invite('${id(40)}','${id(1)}','${id(11)}',0,0,'2027-01-10'); commit;`), /phase1_missing_approval/);
    await db.exec('rollback');
    await db.exec(`update public.invitations set revoked_at='2027-01-10',version=version+1 where id='${id(40)}'`);
    const revoked = await db.query<{ ok: boolean }>(`select public.phase1_reserve_invite('${id(40)}','${id(1)}','${id(11)}',0,1,'2027-01-10') as ok`);
    assert.equal(revoked.rows[0].ok, false);
  } finally { await db.close(); }
});
test('A05 A11 SQL group exit removes spectator summary immediately, never independent participation or historical rows', async () => {
  const db = await database();
  try {
    await db.exec(`delete from public.group_members where member_id='${id(12)}'; delete from public.group_members where member_id='${id(11)}'`);
    await login(db, 2); assert.equal((await db.query('select * from public.phase1_trip_summaries()')).rows.length, 0);
    await login(db, 1); assert.equal(await count(db, 'trips'), 3); assert.equal(await count(db, 'trip_expenses'), 1);
  } finally { await db.close(); }
});
test('A05 A07 SQL private documents and legacy permissive policies cannot widen spectator/participant fields', async () => {
  const db = await database();
  try {
    await db.exec(`create policy legacy_permissive_trip on public.trips for select to authenticated using(true);
      create policy legacy_permissive_expenses on public.trip_expenses for select to authenticated using(true);
      insert into public.private_documents(id,trip_id,owner_member_id,object_key) values ('${id(60)}','${id(30)}','${id(11)}','demo/private-document');
      insert into public.private_document_grants(document_id,member_id) values ('${id(60)}','${id(12)}');
      insert into public.trip_photos(day,trip_id,media_class,url) values (1,'${id(30)}','unclassified','demo-unclassified'),(1,'${id(30)}','album','demo-album');`);
    await login(db, 2);
    assert.equal(await count(db, 'trips'), 0); assert.equal(await count(db, 'trip_expenses'), 0);
    assert.equal(await count(db, 'private_documents'), 0); assert.equal(await count(db, 'trip_photos'), 1);
    await db.exec(`reset role; insert into public.trip_participants(trip_id,member_id,kind) values ('${id(30)}','${id(12)}','group_member')`);
    await login(db, 2); assert.equal(await count(db, 'private_documents'), 1); assert.equal(await count(db, 'trip_photos'), 1);
    await db.exec(`reset role; delete from public.private_document_grants where member_id='${id(12)}'`);
    await login(db, 2); assert.equal(await count(db, 'private_documents'), 0);
    await login(db, 1); assert.equal(await count(db, 'private_documents'), 1); assert.equal(await count(db, 'trip_members'), 0);
  } finally { await db.close(); }
});

test('R2-H1 legacy PUBLIC and column grants plus anon policy cannot read members or elevate roles', async () => {
  const draft = await readFile(new URL('../../supabase/drafts/phase1/001_permission_model.sql', import.meta.url), 'utf8');
  const db = await database(async db => {
    await db.exec(`grant usage on schema public to anon;
      grant select,update on public.trip_members to public;
      grant select(nickname),update(role) on public.trip_members to public,anon,authenticated;
      create sequence public.legacy_member_seq owned by public.trip_members.nickname;
      grant usage,select,update on sequence public.legacy_member_seq to public,anon,authenticated;
      alter table public.trip_members enable row level security;
      create policy legacy_anon_all on public.trip_members to anon using(true) with check(true);
      create policy legacy_public_read on public.trip_members for select to public using(true);`);
    await assert.rejects(db.exec(draft), error => {
      assert.match(String(error), /phase1_unexpected_policies.*trip_members.*legacy_anon_all/s);
      assert.match(String(error), /legacy_public_read/);
      return true;
    });
    await db.exec('rollback');
    // Explicit operator disposition of the named synthetic policy, never blanket dropping.
    await db.exec('drop policy legacy_anon_all on public.trip_members; drop policy legacy_public_read on public.trip_members');
  });
  try {
    await db.exec('set role anon');
    await assert.rejects(db.query('select * from public.trip_members'), /permission denied/);
    await assert.rejects(db.exec(`update public.trip_members set platform_role='owner'`), /permission denied/);
    await assert.rejects(db.exec(`update public.trip_members set role='admin'`), /permission denied/);
    await assert.rejects(db.query('select nickname from public.trip_members'), /permission denied/);
    await assert.rejects(db.query("select nextval('public.legacy_member_seq')"), /permission denied/);
    await db.exec(`reset role;
      grant select,update on public.trip_members to public;
      create policy future_anon_all on public.trip_members to anon using(true) with check(true);
      set role anon;`);
    assert.equal(await count(db, 'trip_members'), 0);
    assert.equal((await db.query("update public.trip_members set platform_role='owner' returning id")).rows.length, 0);
    await db.exec('reset role');
    const fences = await db.query<{ count: number }>(`select count(*)::int as count from pg_policies where schemaname='public' and policyname='phase1_anon_deny' and permissive='RESTRICTIVE'`);
    assert.equal(fences.rows[0].count, 25);
    await login(db, 1);
    assert.equal((await db.query("update public.trip_members set role='admin' returning id")).rows.length, 0);
  } finally { await db.close(); }
});
test('R2-H2 deleted memo author and ambiguous legacy NULL never become shared', async () => {
  const db = await database(async db => {
    await db.exec(`insert into public.trip_members(id,nickname) values ('${id(99)}','Synthetic author');
      insert into public.trips(id,name) values ('${id(90)}','Synthetic legacy');
      insert into public.trip_memos(trip_id,member_id,content) values ('${id(90)}','${id(99)}','private'),('${id(90)}',null,'unknown origin');`);
  });
  try {
    await db.exec(`insert into public.trip_participants(trip_id,member_id,kind) values ('${id(90)}','${id(11)}','group_member');`);
    await login(db, 1); assert.equal((await db.query("select * from public.trip_memos where content='private'")).rows.length, 0);
    await db.exec(`reset role; delete from public.trip_members where id='${id(99)}'`);
    await login(db, 1); assert.equal(await count(db, 'trip_memos'), 0);
    await db.exec(`reset role; insert into public.trip_memos(trip_id,content,visibility) values ('${id(90)}','explicit shared','shared')`);
    await login(db, 1); assert.equal(await count(db, 'trip_memos'), 1);
  } finally { await db.close(); }
});

test('R2-H1 inherited client grants abort with an actionable grant report', async () => {
  const draft = await readFile(new URL('../../supabase/drafts/phase1/001_permission_model.sql', import.meta.url), 'utf8');
  const db = await database(async db => {
    await db.exec(`create role legacy_reader; grant legacy_reader to anon,authenticated; grant select(nickname) on public.trip_members to legacy_reader;`);
    await assert.rejects(db.exec(draft), error => {
      assert.match(String(error), /phase1_unexpected_grants: public.trip_members.*anon:SELECT/s);
      assert.match(String(error), /authenticated:SELECT/);
      return true;
    });
    await db.exec('rollback; revoke legacy_reader from anon,authenticated');
  });
  await db.close();
});
