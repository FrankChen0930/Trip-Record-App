import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { bootstrap } from './bootstrap.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db;
const sql=async name=>readFile(new URL(`../../supabase/phase1/${name}.sql`,import.meta.url),'utf8');
const rows=async(q,a=[]) => (await db.query(q,a)).rows;
const value=async(q,a=[])=>Object.values((await rows(q,a))[0])[0];
async function as(n,fn,claims={}) {
 await db.exec('set role authenticated');
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(n),...claims})]);
 try { return await fn(); } finally { await db.exec('reset role'); }
}
const denied=(q,a=[],message)=>assert.rejects(db.query(q,a),e=>message?e.message===message:e.code==='42501');
before(async()=>{
 db=await bootstrap({extensions:{pgcrypto}});
 await db.exec(`create table auth.identities(user_id uuid,provider text,identity_data jsonb);
 create or replace function auth.uid() returns uuid language sql stable as $$ select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid $$;
 grant usage on schema public,auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;`);
 await db.exec(await readFile(new URL('../../supabase/hotfix/20261225000100_hotfix_rls.sql',import.meta.url),'utf8'));
 await db.exec(await sql('20261226000100_phase1_membership'));
 for(const name of ['20261226000500_add_existing_member','20261226000600_legacy_triage','20261226000700_owner_maintenance','20261226000800_storage_usage','20261226000900_authorization_facts']) await db.exec(await sql(name));
 for(const n of [101,102,103,104,105,106,107,108]) {
  await db.query('insert into auth.users(id) values($1)',[id(n)]);
  await db.query("insert into trip_members(id,user_id,nickname,status,platform_role) values($1,$1,$2,$3,$4)",[id(n),`合成成員${n}`,n===107?'suspended':'active',n===101?'owner':'member']);
 }
 await db.query("insert into trip_members(id,nickname,status) values($1,'合成未綁定','unbound')",[id(109)]);
 await db.query("insert into group_members(group_id,member_id,role) values($1,$2,'admin'),($1,$3,'member'),($4,$5,'admin'),($4,$6,'member')",[id(10),id(102),id(103),id(11),id(104),id(105)]);
 await db.query("insert into trips(id,name,group_id,organizer_member_id,visibility) values($1,'合成私人旅程',$2,$3,'private')",[id(200),id(10),id(103)]);
 await db.query("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'one_off')",[id(200),id(106)]);
 await db.query("insert into trips(id,name) values($1,'合成待整理旅程'),($2,'合成復原旅程')",[id(201),id(202)]);
 await db.query("insert into wish_places(id,title) values($1,'合成待整理收藏')",[id(210)]);
});
after(async()=>{await db?.close();});
test('existing group member RPC: scoped authority, visible active binding, ordinary role, idempotency and audit',async()=>{
 for(const n of [103,104,105,106,107,108,109]) await as(n,()=>denied('select app_add_existing_group_member($1,$2)',[id(10),id(105)],'GROUP_ADMIN_REQUIRED'));
 await as(102,()=>denied('select app_add_existing_group_member($1,$2)',[id(10),id(105)],'TARGET_INVALID'));
 await as(102,()=>denied('select app_add_existing_group_member($1,$2)',[id(10),id(102)],'SELF_CHANGE_FORBIDDEN'));
 for(const role of ['admin','owner',null]) await as(101,()=>denied('select app_add_existing_group_member($1,$2,$3)',[id(10),id(105),role],'ROLE_FORBIDDEN'));
 for(const target of [107,109,999]) await as(101,()=>denied('select app_add_existing_group_member($1,$2)',[id(10),id(target)],'TARGET_INVALID'));
 assert.equal(await as(101,()=>value('select app_add_existing_group_member($1,$2)',[id(10),id(105)])),true);
 assert.equal(await as(101,()=>value('select app_add_existing_group_member($1,$2)',[id(10),id(105)])),false);
 assert.equal(await value("select count(*) from audit_logs where action='group.member_added' and metadata->>'memberId'=$1",[id(105)]),1);
 assert.equal(await value('select role from group_members where group_id=$1 and member_id=$2',[id(10),id(105)]),'member');
 // Existing admin stays admin; ordinary membership operation cannot promote/demote it.
 assert.equal(await as(101,()=>value('select app_add_existing_group_member($1,$2)',[id(10),id(102)])),false);
 assert.equal(await value('select role from group_members where group_id=$1 and member_id=$2',[id(10),id(102)]),'admin');
});
test('legacy triage hides unknown provenance from both group admins; Owner controlled assignment is audited',async()=>{
 for(const n of [103,106,107,108,109]) await as(n,()=>denied('select app_legacy_triage()',[],'GROUP_ADMIN_REQUIRED'));
 for (const n of [102,104]) {
  const hidden=await as(n,()=>value('select app_legacy_triage()'));
  assert.deepEqual(hidden,{trips:[],favorites:[]});
  await as(n,()=>denied('select app_assign_legacy($1,$2,$3,$4)',['trip',id(201),id(n===102?10:11),'合成核對'],'OWNER_REQUIRED'));
 }
 const r=await as(101,()=>value('select app_legacy_triage()'));
 assert.ok(r.trips.some(t=>t.id===id(201))); assert.deepEqual(Object.keys(r.trips[0]).sort(),['id','name']);
 assert.deepEqual(Object.keys(r.favorites[0]).sort(),['id','title']);
 await as(102,()=>denied('select app_assign_legacy($1,$2,$3,$4)',['trip',id(201),id(11),'合成核對'],'OWNER_REQUIRED'));
 const assignment=await as(101,()=>value('select app_assign_legacy($1,$2,$3,$4)',['trip',id(201),id(10),'合成核對']));
 assert.equal(await value('select visibility from trips where id=$1',[id(201)]),'private');
 assert.equal(await value('select legacy_group_edit from trips where id=$1',[id(201)]),false);
 assert.equal(await value('select count(*) from trip_participants where trip_id=$1',[id(201)]),0);
 await as(103,async()=>assert.equal((await rows('select id from trips where id=$1',[id(201)])).length,0));
 await as(101,()=>value('select app_undo_legacy_assignment($1,$2)',[assignment,'合成復原']));
 await as(101,()=>value('select app_undo_legacy_assignment($1,$2)',[assignment,'合成重試']));
 assert.equal(await value('select group_id from trips where id=$1',[id(201)]),null);
});
test('legacy favorite assignment Owner-only, target active, audit, compare-and-set undo',async()=>{
 await as(102,()=>denied('select app_assign_legacy($1,$2,$3,$4)',['favorite',id(210),id(103),'合成核對'],'OWNER_REQUIRED'));
 await as(101,()=>denied('select app_assign_legacy($1,$2,$3,$4)',['favorite',id(210),id(109),'合成核對'],'TARGET_INVALID'));
 const assignment=await as(101,()=>value('select app_assign_legacy($1,$2,$3,$4)',['favorite',id(210),id(103),'合成核對']));
 await as(103,async()=>assert.equal((await rows('select id from wish_places where id=$1',[id(210)])).length,1));
 await as(106,async()=>assert.equal((await rows('select id from wish_places where id=$1',[id(210)])).length,0));
 await db.query('update wish_places set found_by=$1 where id=$2',[id(105),id(210)]);
 await as(101,()=>denied('select app_undo_legacy_assignment($1,$2)',[assignment,'合成復原'],'ASSIGNMENT_CONFLICT'));
 await db.query('update wish_places set found_by=$1 where id=$2',[id(103),id(210)]);
 await as(101,()=>value('select app_undo_legacy_assignment($1,$2)',[assignment,'合成復原']));
 assert.equal(await value('select found_by from wish_places where id=$1',[id(210)]),null);
 assert.ok(await value("select count(*) from audit_logs where action='legacy.assignment_undone'")>=2);
});
test('permission negatives: trip-only cannot read group data/other trips; removed/pending/unbound cannot gain access; invitations cannot elevate',async()=>{
 await as(106,async()=>{
  assert.equal(await value('select app_trip_role($1)',[id(200)]),'participant');
  assert.equal((await rows('select id from groups')).length,0);
  assert.equal((await rows('select * from group_members')).length,0);
  assert.equal(await value('select app_trip_role($1)',[id(201)]),'none');
  await denied("select app_create_invitation($1,'quick')",[{type:'group',groupId:id(10)}],'INVITE_FORBIDDEN');
 });
 await as(103,()=>denied('select app_set_group_admin($1,$2,true)',[id(10),id(103)],'OWNER_REQUIRED'));
 await db.query('delete from group_members where member_id=$1',[id(105)]);
 await as(105,async()=>assert.equal(await value('select app_trip_role($1)',[id(200)]),'none'));
 await as(109,async()=>assert.equal(await value('select app_is_active_member()'),false));
 await as(108,async()=>assert.equal(await value('select count(*) from trips'),0)); // No approved group/trip relationship.
 await db.query('insert into auth.users(id) values($1)',[id(111)]);
 await db.query("insert into auth.identities values($1,'google',$2)",[id(111),{email:'pending@example.test',email_verified:true}]);
 const invitation=await as(102,()=>value("select app_create_invitation($1,'review')",[{type:'group',groupId:id(10)}]));
 await as(111,()=>value('select app_accept_invitation($1)',[invitation.token]));
 await as(111,async()=>{
  assert.equal(await value('select count(*) from trips'),0);
  assert.equal(await value('select count(*) from group_members'),0);
  await denied('select app_add_existing_group_member($1,$2)',[id(10),id(111)],'GROUP_ADMIN_REQUIRED');
 });
});
test('usage RPC Owner-only, explicit metadata DRAFT fallback, no private trip contents',async()=>{
 await db.query('insert into trip_photos(trip_id,day,is_storage,url) values($1,1,false,$2)',[id(200),'https://media.example.test/demo.jpg']);
 for(const n of [102,103,106,107,108]) await as(n,()=>denied('select app_storage_usage_rows()',[],'OWNER_REQUIRED'));
 const r=await as(101,()=>value('select app_storage_usage_rows()'));
 assert.ok(r.some(p=>p.tripId===id(200))); assert.equal(r[0].sizeBytes,undefined); assert.equal(r[0].url,undefined);
});
test('Owner maintenance stub: no client grants, verified reauth/scoped reads/end/timeout audited with no MCP inheritance',async()=>{
 for(const n of [101,102,103]) await as(n,()=>denied('select app_begin_owner_maintenance($1,$2)',[id(200),'合成核對']));
 // Test internal behavior under a fixture-only grant, revoked in finally; the draft has none.
 await db.exec('grant execute on function app_begin_owner_maintenance(uuid,text,integer),app_owner_maintenance(uuid,text) to authenticated');
 try {
  await as(101,()=>denied('select app_begin_owner_maintenance($1,$2)',[id(200),'合成核對'],'REAUTHENTICATION_REQUIRED'));
  const claims={aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)}]};
  await as(101,()=>denied('select app_begin_owner_maintenance($1,$2)',[id(200),'合成核對'],'OWNER_REQUIRED'),{...claims,client_id:'demo-mcp'});
  await as(101,()=>denied('select app_begin_owner_maintenance($1,$2,$3)',[id(200),'合成核對',31],'INVALID_INPUT'),claims);
  const s=await as(101,()=>value('select app_begin_owner_maintenance($1,$2)',[id(200),'合成核對']),claims);
  assert.equal(await as(101,()=>value('select app_trip_role($1)',[id(200)])),'none');
  const summary=await as(101,()=>value("select app_owner_maintenance($1,'read_summary')",[s.id]),claims);
  assert.deepEqual(Object.keys(summary).sort(),['endDate','id','name','startDate']);
  await as(101,()=>denied("select app_owner_maintenance($1,'edit_itinerary')",[s.id],'SCOPE_FORBIDDEN'),claims);
  await as(101,()=>value("select app_owner_maintenance($1,'end')",[s.id]),claims);
  assert.deepEqual(await as(101,()=>value("select app_owner_maintenance($1,'read_summary')",[s.id]),claims),{active:false});
  const timeout=await as(101,()=>value('select app_begin_owner_maintenance($1,$2)',[id(200),'合成到期']),claims);
  await db.query("update app_phase1.owner_maintenance set expires_at=clock_timestamp()-interval '1 second' where id=$1",[timeout.id]);
  assert.deepEqual(await as(101,()=>value('select app_owner_maintenance($1)',[timeout.id]),claims),{active:false});
  for(const action of ['maintenance.entered','maintenance.read_summary','maintenance.ended','maintenance.expired']) assert.ok(await value('select count(*) from audit_logs where action=$1',[action])>0);
 } finally { await db.exec('revoke all on function app_begin_owner_maintenance(uuid,text,integer),app_owner_maintenance(uuid,text) from authenticated'); }
});
test('authorization facts RPC supports spectators without raw trip access and hides foreign/private trips',async()=>{
 await db.query("insert into trips(id,name,group_id,organizer_member_id,visibility) values($1,'合成分享旅程',$2,$3,'limited')",[id(220),id(10),id(103)]);
 await as(102,async()=>{
  assert.equal((await rows('select id from trips where id=$1',[id(220)])).length,0);
  const f=await value('select app_trip_authorization_facts($1)',[id(220)]);
  assert.equal(f.visibility,'limited'); assert.deepEqual(f.participants,[]); assert.equal(f.organizerMemberId,null);
 });
 await as(103,async()=>{const f=await value('select app_trip_authorization_facts($1)',[id(220)]); assert.equal(f.organizerMemberId,id(103)); assert.equal(f.participants[0].memberId,id(103));});
 for(const n of [101,104,105,108,109]) await as(n,async()=>{
  assert.equal(await value('select app_trip_authorization_facts($1)',[id(220)]),null);
  assert.equal(await value('select app_trip_authorization_facts($1)',[id(999)]),null);
 });
});
test('additive rollback preserves data and revokes entry points; global lock/reapply/unlock retains all boundaries',async()=>{
 const count=await value('select count(*) from audit_logs');
 for(const name of ['20261226000900_authorization_facts','20261226000800_storage_usage','20261226000700_owner_maintenance','20261226000600_legacy_triage','20261226000500_add_existing_member']) await db.exec(await sql(`${name}.rollback`));
 await as(101,()=>denied('select app_legacy_triage()'));
 assert.equal(await value('select count(*) from audit_logs'),count);
 for(const name of ['20261226000500_add_existing_member','20261226000600_legacy_triage','20261226000700_owner_maintenance','20261226000800_storage_usage','20261226000900_authorization_facts']) await db.exec(await sql(name));
 await db.exec(await sql('20261226000100_phase1_membership.rollback'));
 await as(101,()=>denied('select app_storage_usage_rows()'));
 await db.exec(await sql('20261226000100_phase1_membership'));
 // Applying additive SQL while locked must not reopen SECURITY DEFINER RPCs.
 for(const name of ['20261226000500_add_existing_member','20261226000600_legacy_triage','20261226000700_owner_maintenance','20261226000800_storage_usage','20261226000900_authorization_facts']) await db.exec(await sql(name));
 await as(101,()=>denied('select app_storage_usage_rows()',[],'MAINTENANCE_LOCKED'));
 await db.exec(await sql('maintenance_unlock'));
 assert.ok(Array.isArray(await as(101,()=>value('select app_storage_usage_rows()'))));
 await as(107,()=>denied('select app_legacy_triage()',[],'GROUP_ADMIN_REQUIRED'));
 await as(101,()=>denied('select app_begin_owner_maintenance($1,$2)',[id(200),'合成核對']));
});
