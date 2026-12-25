import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { bootstrap, productionStorageName } from './bootstrap.mjs';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db, forward, rollback, legacySnapshot;
const rows = async (q,args=[]) => (await db.query(q,args)).rows;
const value = async (q,args=[]) => Object.values((await rows(q,args))[0])[0];
async function as(user,fn,role='authenticated') {
 await db.exec(`set role ${role}`);
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user?id(user):null})]);
 try {return await fn();} finally {await db.exec('reset role');}
}
const error = (q,args,reason) => assert.rejects(db.query(q,args),e=>e.message===reason);
// Expected SQL errors inside a regression transaction must not abort later checks.
async function denied(q,args=[],reason) {
 await db.exec('savepoint r7_denied');
 try {
  await assert.rejects(async()=>{
   try {await db.query(q,args);} finally {await db.exec('rollback to savepoint r7_denied');}
  },e=>reason?e.message===reason:e.code==='42501');
 } finally {await db.exec('release savepoint r7_denied');}
}
async function identity(n,email=`person${n}@example.test`,verified=true) {
 await db.query('insert into auth.users(id) values($1)',[id(n)]);
 await db.query("insert into auth.identities values($1,'google',$2)",[id(n),{email,email_verified:verified}]);
}
async function member(n,group,role='member') {
 await identity(n);
 await db.query("insert into trip_members(id,user_id,nickname,status) values($1,$1,$2,'active')",[id(n),`合成成員${n}`]);
 if(group) await db.query('insert into group_members(group_id,member_id,role) values($1,$2,$3)',[id(group),id(n),role]);
}
async function invite(target='trip',mode='quick',options={}) {
 const {group=10,trip=200,actor=1,max=null,email=null,binding=null,existing=null}=options;
 return as(actor,()=>value('select app_create_invitation($1,$2,null,$3,null,$4,$5,$6)',[{type:target,groupId:id(group),...(target==='group'?{}:{tripId:id(trip)})},mode,max,email,binding?id(binding):null,existing?id(existing):null]));
}
const accept=(n,i)=>as(n,()=>value('select app_accept_invitation($1)',[i.token]));
before(async()=>{
 db=await bootstrap({extensions:{pgcrypto}});
 await db.exec(`create table auth.identities(user_id uuid,provider text,identity_data jsonb);
 create or replace function auth.uid() returns uuid language sql stable as $$ select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid $$;
 grant usage on schema public,auth to anon,authenticated;
 grant execute on function auth.uid() to anon,authenticated;`);
 await db.exec(await readFile(new URL('../../supabase/hotfix/20261225000100_hotfix_rls.sql',import.meta.url),'utf8'));
 await db.exec(`create schema storage;
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner uuid,metadata jsonb);
 create table storage.buckets(id text primary key,name text,public boolean);
 grant usage on schema storage to anon,authenticated;
 grant all on storage.objects to anon,authenticated;
 insert into storage.objects(bucket_id,name) values('trip-covers','synthetic.jpg'),('trip-photos','synthetic.jpg');`);
 await db.exec(await readFile(new URL('../../supabase/migrations/'+productionStorageName,import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../../supabase/hotfix/20261225000200_storage_media_policies.sql',import.meta.url),'utf8'));
 forward=await readFile(new URL('../../supabase/phase1/20261226000100_phase1_membership.sql',import.meta.url),'utf8');
 rollback=await readFile(new URL('../../supabase/phase1/20261226000100_phase1_membership.rollback.sql',import.meta.url),'utf8');
 await db.query("insert into trip_members(id,nickname) values($1,'合成同名'),($2,'合成同名')",[id(346),id(347)]);
 await db.query("insert into trip_expenses(id,trip_id,item_name,amount,payer,participants,split_details) values($1,$2,'合成零元',0,'合成同名',array['合成同名'],'{\"合成同名\":0}')",[id(348),id(40)]);
 legacySnapshot=await rows('select * from trip_expenses where trip_id in ($1,$2,$3) order by id',[id(40),id(41),id(42)]);
 await db.exec('create policy phase1_future_fence on trip_itinerary for select to authenticated using(true)');
 await db.exec(forward);
 assert.equal(await value('select platform_role from trip_members where id=$1',[id(20)]),'member');
 await db.query("update trip_members set platform_role='owner' where id=$1",[id(20)]);
 for(const n of [1,2]) await db.query("insert into auth.identities values($1,'google',$2)",[id(n),{email:`person${n}@example.test`,email_verified:true}]);
 await member(101,10); // 甲 organizer
 await member(102,10); // 乙 participant
 await member(103,10); // 丙 spectator
 await member(104,11); // 丁 cross group participant
 await member(105,11); // 戊 unrelated
 await member(106); // 己 one-off
 await member(107,10); // 庚 later joiner
 await member(108,10,'admin');
 await db.query("insert into trips(id,name,group_id,organizer_member_id) values($1,'合成旅程',$2,$3)",[id(200),id(10),id(101)]);
 for(const n of [102,104,106]) await db.query("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'one_off')",[id(200),id(n)]);
 await db.query("insert into trip_itinerary(id,trip_id,day,item_type,location,note,map_url) values($1,$2,1,'activity','合成公園','PRIVATE-NOTE','https://example.test/private')",[id(201),id(200)]);
 await db.query("insert into trip_itinerary(day,trip_id,item_type,location) values(1,$1,'ticket','PRIVATE-TICKET')",[id(200)]);
 await db.query("insert into trip_expenses(payer,participants,trip_id,item_name,amount) values('合成付款人',array['合成付款人'],$1,'合成帳務',1)",[id(200)]);
 await db.query("insert into trip_memos(trip_id,member_id,content) values($1,$2,'PRIVATE-MEMO')",[id(200),id(101)]);
});
after(async()=>{await db?.close();});
test('A02 anonymous, unbound, pending, suspended: fail closed, status only',async()=>{
 await as(null,async()=>{
  for(const t of ['trips','trip_participants','invitations','invite_applications','audit_logs']) await assert.rejects(db.query(`select * from ${t}`),e=>e.code==='42501');
  await assert.rejects(db.query("select app_preview_invitation('synthetic')"),e=>e.code==='42501');
 },'anon');
 await identity(300);
 const i=await invite('group','review');
 const a=await accept(300,i); assert.equal(a.status,'pending');
 await as(300,async()=>{
  for(const q of ['select id from trips','select id from groups','select id from trip_members','select * from audit_logs','select * from trip_participants']) assert.equal((await rows(q)).length,0);
  assert.equal((await rows('select id,status from invite_applications')).length,1);
  await assert.rejects(db.query('select applicant_user_id from invite_applications'),e=>e.code==='42501');
  await assert.rejects(db.query("insert into invite_applications(invitation_id,applicant_user_id) values($1,$2)",[i.id,id(300)]),e=>e.code==='42501');
 });
 await db.query("update trip_members set status='suspended' where id=$1",[id(102)]);
 await as(102,async()=>{assert.equal(await value('select app_is_active_member()'),false); assert.equal((await rows('select id from trips')).length,0);assert.equal((await rows('select * from trip_participants')).length,0);});
 await db.query("update trip_members set status='active' where id=$1",[id(102)]);
 await as(300,()=>value('select app_claim_member_by_verified_email()')).then(x=>assert.equal(x,'INVITATION_REQUIRED'));
});
test('A03 all nine target/mode combinations, preview, approval, idempotence, ordinary roles',async()=>{
 let n=310;
 for(const target of ['group','group_trip','trip']) for(const mode of ['quick','review','email_bound']) {
  n++; await identity(n);
  const i=await invite(target,mode,{email:mode==='email_bound'?`person${n}@example.test`:null});
  await as(n,async()=>{assert.equal((await value('select app_preview_invitation($1)',[i.token])).mode,mode);});
  assert.equal(await value('select used_count from invitations where id=$1',[i.id]),0);
  let result=await accept(n,i);
  if(mode==='review') {
   assert.equal(result.status,'pending');
   assert.equal((await accept(n,i)).applicationId,result.applicationId);
   assert.equal(await value('select count(*) from trip_members where user_id=$1',[id(n)]),0);
   result=await as(108,()=>value('select app_approve_application($1)',[result.applicationId]));
  }
  assert.equal(result.status,'joined',`${target}/${mode}`);
  const mid=result.memberId;
  assert.equal(await value('select count(*) from group_members where group_id=$1 and member_id=$2',[id(10),mid]),target==='trip'?0:1);
  assert.equal(await value('select count(*) from trip_participants where trip_id=$1 and member_id=$2',[id(200),mid]),target==='group'?0:1);
  assert.equal(await value('select platform_role from trip_members where id=$1',[mid]),'member');
  assert.equal((await accept(n,i)).status,'already_joined');
  assert.equal(await value('select used_count from invitations where id=$1',[i.id]),1);
  assert.equal((await rows('select id from invitations where token_hash=extensions.digest($1,\'sha256\')',[i.token])).length,1);
 }
});
test('A03 wrong email, unverified, expired, revoked, single seat, approval rechecks and batch results',async()=>{
 for(const n of [330,331,332,333,334,335]) await identity(n);
 await identity(336,'unverified@example.test',false);
 const bound=await invite('trip','email_bound',{email:'person330@example.test'});
 await as(331,()=>error('select app_accept_invitation($1)',[bound.token],'WRONG_EMAIL'));
 const i=await invite('trip','quick',{max:1});
 await as(336,()=>error('select app_accept_invitation($1)',[i.token],'GOOGLE_VERIFIED_REQUIRED'));
 assert.equal((await accept(330,i)).status,'joined');
 await as(331,()=>error('select app_accept_invitation($1)',[i.token],'INVITE_FULL'));
 const revoked=await invite(); await as(108,()=>value('select app_revoke_invitation($1)',[revoked.id]));
 await as(331,()=>error('select app_accept_invitation($1)',[revoked.token],'INVITE_REVOKED'));
 const expired=await invite(); await db.query("update invitations set expires_at=now()-interval '1 day' where id=$1",[expired.id]);
 await as(331,()=>error('select app_accept_invitation($1)',[expired.token],'INVITE_EXPIRED'));
 const review=await invite('trip','review',{max:1});
 const a=await accept(332,review),b=await accept(333,review);
 const batch=await as(108,()=>value('select app_batch_approve_applications($1)',[[a.applicationId,b.applicationId]]));
 assert.deepEqual(batch.map(x=>x.ok),[true,false]); assert.equal(batch[1].error,'INVITE_FULL');
 const r=await invite('trip','review'); const ra=await accept(334,r);
 await as(108,()=>value('select app_revoke_invitation($1)',[r.id]));
 await as(108,()=>error('select app_approve_application($1)',[ra.applicationId],'INVITE_REVOKED'));
 const e=await invite('trip','review'); const ea=await accept(335,e);
 await db.query("update invitations set expires_at=now()-interval '1 day' where id=$1",[e.id]);
 await as(108,()=>error('select app_approve_application($1)',[ea.applicationId],'INVITE_EXPIRED'));
});
test('A03 repeat joins do not restore removed qualification; existing active account keeps other groups while pending',async()=>{
 await identity(337);
 const i=await invite('trip','quick'); const joined=await accept(337,i);
 await as(101,()=>value('select app_remove_trip_participant($1,$2)',[id(200),joined.memberId]));
 assert.equal((await accept(337,i)).status,'already_joined');
 assert.equal(await value('select count(*) from trip_participants where trip_id=$1 and member_id=$2',[id(200),joined.memberId]),0);
 const second=await invite('group','review',{group:11});
 const a=await accept(106,second); assert.equal(a.status,'pending');
 await as(106,()=>value('select app_can_edit_trip($1)',[id(200)])).then(x=>assert.equal(x,true));
 await as(108,()=>error('select app_approve_application($1)',[a.applicationId],'INVITE_FORBIDDEN'));
});
test('A04 explicit binding retains UUID and expense display references; conflicting binding unchanged',async()=>{
 await identity(340,'bound@example.test'); await identity(341,'bound@example.test');
 await db.query("insert into trip_members(id,nickname,email) values($1,'合成未綁定','bound@example.test')",[id(342)]);
 await db.query('insert into group_members(group_id,member_id) values($1,$2)',[id(10),id(342)]);
 await db.query("insert into trip_expenses(item_name,amount,id,trip_id,payer,participants) values('合成帳目',0,$1,$2,'合成未綁定',array['合成未綁定'])",[id(343),id(200)]);
 const before=await rows('select * from trip_expenses where id=$1',[id(343)]);
 const i=await invite('group_trip','email_bound',{email:'bound@example.test',binding:342});
 assert.equal((await accept(340,i)).memberId,id(342));
 assert.deepEqual(await rows('select * from trip_expenses where id=$1',[id(343)]),before);
 await as(341,()=>error('select app_accept_invitation($1)',[i.token],'BINDING_CONFLICT'));
 assert.equal(await value('select user_id from trip_members where id=$1',[id(342)]),id(340));
});
test('A04 existing unbound group relation must still activate binding and consume one seat',async()=>{
 await identity(344,'group-bound@example.test');
 await db.query("insert into trip_members(id,nickname,email) values($1,'合成群組未綁定','group-bound@example.test')",[id(345)]);
 await db.query('insert into group_members(group_id,member_id) values($1,$2)',[id(10),id(345)]);
 const i=await invite('group','email_bound',{email:'group-bound@example.test',binding:345});
 assert.equal((await accept(344,i)).status,'joined');
 assert.equal(await value('select user_id from trip_members where id=$1',[id(345)]),id(344));
 assert.equal(await value('select used_count from invitations where id=$1',[i.id]),1);
 assert.equal((await accept(344,i)).status,'already_joined');
});
test('A05 甲–庚, visibility changes, strict projections, group exit retains independent participation',async()=>{
 await as(101,()=>value("select app_publish_trip_item($1,'itinerary',$2,true)",[id(200),id(201)]));
 for(const [n,role] of [[101,'organizer'],[102,'participant'],[103,'spectator'],[104,'participant'],[105,'none'],[106,'participant'],[107,'spectator']]) await as(n,async()=>{
  assert.equal(await value('select app_trip_role($1)',[id(200)]),role);
  assert.equal(await value('select app_can_edit_trip($1)',[id(200)]),['organizer','participant'].includes(role));
  assert.equal((await rows('select id from trips where id=$1',[id(200)])).length,['organizer','participant'].includes(role)?1:0);
  const summary=await rows('select * from app_trip_summaries() where id=$1',[id(200)]);
  assert.equal(summary.length,role==='none'?0:1);
  if(role==='spectator') {
   const content=await value('select app_trip_shared_content($1)',[id(200)]);
   assert.equal(content.itinerary.length,1);
   assert.ok(!JSON.stringify(content).includes('PRIVATE'));
   assert.equal(content.itinerary[0].note,undefined);
   for(const table of ['trip_expenses','trip_itinerary','trip_memos','trip_photos']) assert.equal((await rows(`select * from ${table} where trip_id=$1`,[id(200)])).length,0,`${n}/${table}`);
   assert.equal((await rows('select s.id from trip_member_ticket_status s join trip_itinerary i on i.id=s.itinerary_id where i.trip_id=$1',[id(200)])).length,0);
  }
 });
 await as(106,async()=>{assert.equal((await rows('select * from groups')).length,0);assert.equal((await rows('select id from trip_members')).some(m=>m.id===id(103)),false);});
 for(const visibility of ['limited','private','group_shared']) {
  await as(101,()=>value('update trips set visibility=$1 where id=$2 returning visibility',[visibility,id(200)]));
  await as(103,async()=>{const summary=await rows('select * from app_trip_summaries() where id=$1',[id(200)]); assert.equal(summary.length,visibility==='private'?0:1); if(visibility==='limited') assert.equal(await value('select app_trip_shared_content($1)',[id(200)]),null);});
 }
 await as(103,()=>value('select app_remove_group_member($1,$2)',[id(10),id(103)]));
 await as(103,()=>value('select app_trip_role($1)',[id(200)])).then(x=>assert.equal(x,'none'));
 await as(102,()=>value('select app_remove_group_member($1,$2)',[id(10),id(102)]));
 await as(102,()=>value('select app_trip_role($1)',[id(200)])).then(x=>assert.equal(x,'participant'));
});
test('A06 no cross-group admin, escalation, automatic admission or organizer newcomer invitations',async()=>{
 await as(108,()=>error('select app_set_group_admin($1,$2,true)',[id(10),id(108)],'OWNER_REQUIRED'));
 await as(108,async()=>{await assert.rejects(db.query("update group_members set role='admin'"),e=>e.code==='42501'); await assert.rejects(db.query("update trip_members set platform_role='owner' where id=$1",[id(108)]),e=>e.code==='42501');});
 await assert.rejects(invite('trip','quick',{group:11,trip:41,actor:108}),e=>e.message==='INVITE_FORBIDDEN');
 await assert.rejects(invite('trip','quick',{actor:101}),e=>e.message==='INVITE_FORBIDDEN');
 await assert.rejects(invite('trip','review',{actor:101}),e=>e.message==='INVITE_FORBIDDEN');
 const i=await invite('trip','review',{actor:101,existing:107});
 await as(105,()=>error('select app_accept_invitation($1)',[i.token],'EXISTING_MEMBER_REQUIRED'));
 const a=await accept(107,i); await as(108,()=>value('select app_approve_application($1)',[a.applicationId]));
 await as(1,()=>value('select app_trip_role($1)',[id(200)])).then(x=>assert.equal(x,'spectator')); // owner has no bypass
});
test('legacy co-editing retained, new trips automatically include organizer and reject forged compatibility',async()=>{
 await as(2,async()=>{
  assert.equal(await value('select app_can_edit_trip($1)',[id(40)]),true);
  assert.equal((await rows('update trip_itinerary set location=location where trip_id=$1 returning id',[id(40)])).length,1);
  const [t]=await rows("insert into trips(name,group_id) values('合成新旅程',$1) returning id,legacy_group_edit,organizer_member_id",[id(10)]);
  assert.equal(t.legacy_group_edit,false); assert.equal(t.organizer_member_id,id(21));
  assert.equal((await rows('select * from trip_participants where trip_id=$1',[t.id])).length,1);
  await error("update trips set legacy_group_edit=true where id=$1",[t.id],'TRIP_FORBIDDEN');
 });
});
test('R7 no client can enable legacy on a new trip or forge migration eligibility',async()=>{
 await db.exec('begin');
 try {
 for(const n of [101,1]) for(const enabled of [true,null]) await as(n,()=>denied('select app_set_legacy_group_edit($1,$2)',[id(200),enabled],'LEGACY_ENABLE_FORBIDDEN'));
 assert.equal(await value('select legacy_group_edit from trips where id=$1',[id(200)]),false);
 assert.equal(await value('select legacy_eligible from trips where id=$1',[id(200)]),false);
 assert.equal(await value('select legacy_eligible from trips where id=$1',[id(40)]),true);
 for(const n of [101,1]) await as(n,async()=>{
  assert.equal(await value("select has_column_privilege('authenticated','public.trips','legacy_eligible','UPDATE')"),false);
  assert.equal(await value("select has_column_privilege('authenticated','public.trips','legacy_eligible','INSERT')"),false);
  await denied('update trips set legacy_eligible=true where id=$1',[id(200)]);
  await denied("insert into trips(name,group_id,legacy_eligible) values('合成偽造',$1,true)",[id(10)]);
 });
 } finally {await db.exec('rollback; reset role');}
});
test('R7 eligible legacy preserves shared co-editing while private content stays denied',async()=>{
 // Transaction rolls back all synthetic edits so historical snapshot assertions stay meaningful.
 await db.exec('begin');
 try {
  await identity(3); await identity(4);
  await db.query("update trip_members set user_id=$1,status='active' where id=$2",[id(3),id(22)]);
  await db.query("update trip_members set user_id=$1,status='active' where id=$2",[id(4),id(23)]);
  await db.query('update trips set organizer_member_id=$1 where id=$2',[id(101),id(41)]);
  await db.query("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'group_member')",[id(41),id(102)]);
  for(const n of [1,101,102,4]) await as(n,async()=>{
   assert.equal((await rows('select * from trip_memos where trip_id=$1',[id(41)])).length,0,`private/unknown memos denied to ${n}`);
   assert.equal((await rows('update trip_memos set content=content where trip_id=$1 returning id',[id(41)])).length,0);
   assert.equal((await rows('delete from trip_memos where trip_id=$1 returning id',[id(41)])).length,0);
   await denied("insert into trip_memos(trip_id,member_id,content) values($1,$2,'合成偽造私人筆記')",[id(41),id(22)]);
   for(const table of ['trip_journals','trip_accommodations']) {
    assert.equal((await rows(`select * from ${table} where trip_id=$1`,[id(41)])).length,0,table);
    assert.equal((await rows(`delete from ${table} where trip_id=$1 returning id`,[id(41)])).length,0,table);
    const col=table==='trip_journals'?'content':'note';
    assert.equal((await rows(`update ${table} set ${col}=${col} where trip_id=$1 returning id`,[id(41)])).length,0,table);
   }
   assert.equal((await rows('select * from trip_member_ticket_status where itinerary_id=$1',[id(51)])).length,0);
   assert.equal((await rows('update trip_member_ticket_status set is_ready=true where itinerary_id=$1 returning id',[id(51)])).length,0);
   assert.equal((await rows('select * from trip_itinerary where id=$1',[id(51)])).length,0,'private ticket details');
   assert.equal((await rows("select * from trip_bucket_list where trip_id=$1 and category<>'attraction'",[id(41)])).length,0,'unclassified booking/notes');
  });
  await as(1,async()=>{
   assert.equal((await rows('select * from trip_memos where id=$1',[id(111)])).length,0,'Owner has no private bypass');
  });
  // The actual author is synthetic user 3 (member 22), a snapshot member.
  await as(3,async()=>{
   assert.equal((await rows('select * from trip_memos where id=$1',[id(111)])).length,1);
   assert.equal((await rows('update trip_memos set content=content where id=$1 returning id',[id(111)])).length,1);
  });
  await as(4,async()=>{
   for(const [table,key] of [['trip_itinerary',52],['trip_bucket_list',90],['trip_expenses',81],['trip_photos',131]]) {
    assert.equal((await rows(`select id from ${table} where id=$1`,[id(key)])).length,1,table);
    assert.equal((await rows(`update ${table} set id=id where id=$1 returning id`,[id(key)])).length,1,table);
    assert.equal((await rows(`delete from ${table} where id=$1 returning id`,[id(key)])).length,1,table);
   }
  });
  await as(101,()=>value('select app_set_legacy_group_edit($1,false)',[id(41)]));
  for(const n of [101,1]) await as(n,()=>denied('select app_set_legacy_group_edit($1,true)',[id(41)],'LEGACY_ENABLE_FORBIDDEN'));
  await as(4,()=>value('select app_can_edit_trip($1)',[id(41)])).then(x=>assert.equal(x,false));
  // Reviewed human Owner maintenance path; never exposed as a client RPC.
  await db.query('update trips set legacy_group_edit=true where id=$1 and legacy_eligible',[id(41)]);
  await as(4,async()=>{
   assert.equal(await value('select app_can_edit_trip($1)',[id(41)]),true);
   assert.equal((await rows('select id from trip_memos where trip_id=$1',[id(41)])).length,0);
  });
 } finally {await db.exec('rollback; reset role');}
});
test('private trips exclude group admin, Owner and legacy spectators; no-group historical data remains restricted',async()=>{
 await db.query("insert into trips(id,name,organizer_member_id,group_id,visibility,legacy_group_edit) values($1,'合成私人旅程',$2,$3,'private',true)",[id(202),id(101),id(10)]);
 for(const n of [108,1,105]) await as(n,async()=>{
  assert.equal(await value('select app_trip_role($1)',[id(202)]),'none');
  assert.equal(await value('select app_can_edit_trip($1)',[id(202)]),false);
  assert.equal((await rows('select id from trips where id=$1',[id(202)])).length,0);
 });
 await db.query("insert into trips(id,name,legacy_group_edit) values($1,'合成無群組歷史',true)",[id(203)]);
 for(const n of [1,101,108]) await as(n,()=>value('select app_can_read_trip($1)',[id(203)])).then(x=>assert.equal(x,false));
});
test('audit immutable, no raw token/email leakage, internal routines inaccessible',async()=>{
 await as(108,async()=>{
  assert.equal((await rows('select * from audit_logs')).length,0);
  await assert.rejects(db.query("insert into audit_logs(action,target_type) values('forged','x')"),e=>e.code==='42501');
  await assert.rejects(db.query('select app_phase1.google_email($1)',[id(1)]),e=>e.code==='42501');
  await assert.rejects(db.query('select token_hash from invitations'),e=>e.code==='42501');
 });
 const logs=await as(1,()=>rows('select * from audit_logs')); assert.ok(logs.length>0);
 assert.ok(!JSON.stringify(logs).includes('@')); assert.ok(!JSON.stringify(logs).includes('token'));
 const exposed=await rows("select p.proname,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'app_%' and has_function_privilege('authenticated',p.oid,'execute')");
 for(const p of exposed) assert.ok(p.proconfig.includes('search_path=""'),p.proname);
});
test('A03 queued contenders consume one last seat; group+trip failure is atomic',async()=>{
 await identity(350); await identity(351);
 const i=await invite('trip','quick',{max:1});
 // PGlite exposes one backend per instance; Promise.all queues calls on that backend.
 // This is a queued race, NOT evidence of multi-session PostgreSQL locking.
 await db.exec('set role authenticated');
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(350)})]);
 const first=db.query('select app_accept_invitation($1)',[i.token]);
 const switchUser=db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(351)})]);
 const second=db.query('select app_accept_invitation($1)',[i.token]);
 const attempts=await Promise.allSettled([first,switchUser,second]); await db.exec('reset role');
 assert.equal(attempts[0].status,'fulfilled'); assert.equal(attempts[2].status,'rejected');
 assert.equal(attempts[2].reason.message,'INVITE_FULL');
 assert.equal(await value('select used_count from invitations where id=$1',[i.id]),1);
 await identity(352);
 const atomic=await invite('group_trip','quick');
 await db.exec("create function app_phase1.test_reject_participant() returns trigger language plpgsql as $$ begin raise exception 'SYNTHETIC_WRITE_FAILURE'; end $$; create trigger test_reject_participant before insert on trip_participants for each row execute function app_phase1.test_reject_participant()");
 try {await as(352,()=>error('select app_accept_invitation($1)',[atomic.token],'SYNTHETIC_WRITE_FAILURE'));}
 finally {await db.exec('drop trigger test_reject_participant on trip_participants; drop function app_phase1.test_reject_participant()');}
 assert.equal(await value('select count(*) from trip_members where user_id=$1',[id(352)]),0);
 assert.equal(await value('select used_count from invitations where id=$1',[atomic.id]),0);
 assert.equal(await value('select count(*) from invitation_receipts where invitation_id=$1',[atomic.id]),0);
});
test('application management: group-scoped queue, rejection, withdrawal, suspended status denial',async()=>{
 await identity(360); await identity(361);
 const i=await invite('group','review'); const a=await accept(360,i), b=await accept(361,i);
 const queue=await as(108,()=>rows('select * from app_list_invite_applications($1)',[i.id]));
 assert.equal(queue.length,2); assert.equal(queue[0].applicant_user_id,undefined);
 await as(105,()=>error('select * from app_list_invite_applications($1)',[i.id],'INVITE_FORBIDDEN'));
 await as(108,()=>value('select app_reject_application($1)',[a.applicationId]));
 await as(361,()=>value('select app_withdraw_application($1)',[b.applicationId]));
 assert.equal(await value('select status from invite_applications where id=$1',[a.applicationId]),'rejected');
 assert.equal(await value('select status from invite_applications where id=$1',[b.applicationId]),'withdrawn');
 await db.query("insert into trip_members(id,user_id,status) values($1,$1,'suspended')",[id(360)]);
 await as(360,()=>rows('select id,status from invite_applications')).then(x=>assert.deepEqual(x,[]));
});
test('A07 media hotfix reference triggers survive; protected Storage stays closed pending batch B',async()=>{
 // Remove only the SYNTHETIC fixture emergency policy in a rolled-back transaction,
 // proving Phase1 has its own fence even after a future owner switch-over.
 await db.exec('begin');
 try {
  await db.exec('drop policy trip_record_emergency_lockdown on storage.objects');
  for(const n of [1,101,103,105]) await as(n,async()=>{assert.equal((await rows('select * from storage.objects')).length,0);});
 } finally {await db.exec('rollback; reset role');}
 assert.equal((await rows("select tgname from pg_trigger where tgname in ('hotfix_cover_reference','hotfix_photo_reference')")).length,2);
 await as(101,()=>error("insert into trip_photos(day,url,trip_id,is_storage,storage_path) values(1,'https://media.example.test/synthetic.jpg',$1,true,$2)",[id(200),`trips/${id(41)}/forged.jpg`],'HOTFIX_PHOTO_PATH_INVALID'));
 const [photo]=await rows("insert into trip_photos(url,trip_id,day) values('https://media.example.test/synthetic.jpg',$1,1) returning id",[id(200)]);
 await as(108,()=>value('select app_trip_shared_content($1)',[id(200)])).then(x=>assert.deepEqual(x.album,[]));
 await as(101,()=>value("select app_publish_trip_item($1,'album',$2,true)",[id(200),photo.id]));
 await as(108,()=>value('select app_trip_shared_content($1)',[id(200)])).then(x=>assert.deepEqual(x.album,[{id:photo.id,day:1}]));
 await as(106,()=>rows('delete from trip_photos where id=$1 returning id',[photo.id])).then(x=>assert.equal(x.length,0));
});
test('A11 ambiguous names and zero splits remain unchanged; group history never becomes participants',async()=>{
 assert.deepEqual(await rows('select * from trip_expenses where trip_id in ($1,$2,$3) order by id',[id(40),id(41),id(42)]),legacySnapshot);
 assert.deepEqual(await rows('select user_id,status from trip_members where id in ($1,$2) order by id',[id(346),id(347)]),[{user_id:null,status:'unbound'},{user_id:null,status:'unbound'}]);
 assert.equal(await value('select count(*) from trip_participants where trip_id in ($1,$2,$3)',[id(40),id(41),id(42)]),0);
 assert.equal(await value('select count(*) from trips where id in ($1,$2,$3) and organizer_member_id is null',[id(40),id(41),id(42)]),3);
});
test('A11 personal collections keep ownership; unknown legacy wishes are restricted even for Owner',async()=>{
 await db.query("insert into wish_places(id,title,found_by) values($1,'合成未知歸屬',null),($2,'合成個人收藏',$3)",[id(370),id(371),id(106)]);
 for(const n of [1,108,105]) await as(n,async()=>{assert.equal((await rows('select id from wish_places where id in ($1,$2)',[id(370),id(371)])).length,0);});
 await as(106,()=>rows('select id from wish_places where id=$1',[id(371)])).then(x=>assert.equal(x.length,1));
});
test('typed read RPCs return only authorized membership, participant and audit fields',async()=>{
 const me=await as(106,()=>value('select app_current_membership()')); assert.equal(me.id,id(106)); assert.deepEqual(me.groups,[]); assert.equal(me.platformRole,'member');
 const people=await as(106,()=>rows('select * from app_list_trip_participants($1)',[id(200)]));
 assert.ok(people.some(p=>p.member_id===id(101))); assert.equal(people[0].email,undefined); assert.equal(people[0].user_id,undefined);
 await as(108,()=>error('select * from app_list_trip_participants($1)',[id(200)],'TRIP_FORBIDDEN'));
 const invites=await as(108,()=>value('select app_list_invitations()')); assert.ok(invites.length>0); assert.equal(invites[0].token_hash,undefined); assert.equal(invites[0].bound_email,undefined);
 assert.ok((await as(1,()=>rows('select * from app_list_audit_logs(10)'))).length<=10);
 await as(108,()=>error('select * from app_list_audit_logs(10)',[],'OWNER_REQUIRED'));
});
test('R6 privileged unbound binding requires explicit Owner confirmation at create and accept; appointment requires active binding',async()=>{
 for(const n of [400,401,402,403]) {
  await db.query("insert into trip_members(id,nickname) values($1,'合成待綁定')",[id(n)]);
  await db.query('insert into group_members(group_id,member_id) values($1,$2)',[id(10),id(n)]);
 }
 await db.query("update trip_members set platform_role='owner' where id=$1",[id(400)]);
 await db.query("insert into group_members(group_id,member_id,role) values($1,$2,'admin')",[id(11),id(401)]);
 for(const n of [400,401]) {
  await assert.rejects(invite('group','email_bound',{actor:108,email:`person${n+10}@example.test`,binding:n}),e=>e.message==='BINDING_CONFLICT');
  await assert.rejects(invite('group','email_bound',{email:`person${n+10}@example.test`,binding:n}),e=>e.message==='BINDING_CONFLICT');
  await identity(n+10);
  const i=await as(1,()=>value("select app_create_invitation($1,'email_bound',null,null,null,$2,$3,null,true)",[{type:'group',groupId:id(10)},`person${n+10}@example.test`,id(n)]));
  assert.equal((await accept(n+10,i)).memberId,id(n));
 }
 const i=await invite('group','email_bound',{actor:108,email:'person412@example.test',binding:402});
 await identity(412);
 await db.query("insert into group_members(group_id,member_id,role) values($1,$2,'admin')",[id(11),id(402)]);
 await as(412,()=>error('select app_accept_invitation($1)',[i.token],'BINDING_CONFLICT'));
 const j=await invite('group','email_bound',{actor:108,email:'person413@example.test',binding:403});
 await identity(413); await db.query("update trip_members set platform_role='owner' where id=$1",[id(403)]);
 await as(413,()=>error('select app_accept_invitation($1)',[j.token],'BINDING_CONFLICT'));
 await as(1,()=>error('select app_set_group_admin($1,$2,true)',[id(10),id(402)],'ACTIVE_BOUND_MEMBER_REQUIRED'));
});
test('R6 migration snapshot excludes later joiners and switch revokes historical rights',async()=>{
 await member(420,10);
 const [ticket]=await rows("insert into trip_itinerary(day,trip_id,item_type,location) values(1,$1,'ticket','合成歷史票券') returning id",[id(40)]);
 await db.query("insert into trip_member_ticket_status(itinerary_id,member_name) values($1,'合成歷史同行者')",[ticket.id]);
 await as(2,async()=>{
  assert.ok((await rows('select * from trip_expenses where trip_id=$1',[id(40)])).length>0);
  assert.equal((await rows('select * from trip_member_ticket_status where itinerary_id=$1',[ticket.id])).length,0,'R7 private tickets never inherit legacy');
 });
 await as(420,async()=>{
  assert.equal(await value('select app_can_edit_trip($1)',[id(40)]),false);
  assert.equal((await rows('select * from trip_expenses where trip_id=$1',[id(40)])).length,0);
  assert.equal((await rows('select * from trip_member_ticket_status where itinerary_id=$1',[ticket.id])).length,0);
 });
 await as(2,()=>value('select app_can_edit_trip($1)',[id(40)])).then(x=>assert.equal(x,true));
 await as(1,()=>value('select app_set_legacy_group_edit($1,false)',[id(40)]));
 await as(2,async()=>{
  assert.equal(await value('select app_can_edit_trip($1)',[id(40)]),false);
  assert.equal((await rows('select * from trip_expenses where trip_id=$1',[id(40)])).length,0);
  assert.equal((await rows('select * from trip_member_ticket_status where itinerary_id=$1',[ticket.id])).length,0);
 });
});
test('R6 removal hides private trip IDs with unconditional count-free hint',async()=>{
 await member(421,10);
 await db.query("insert into trips(id,name,group_id,organizer_member_id,visibility) values($1,'合成隱藏',$2,$3,'private')",[id(422),id(10),id(101)]);
 await db.query("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'group_member')",[id(422),id(421)]);
 const r=await as(108,()=>value('select app_remove_group_member($1,$2)',[id(10),id(421)]));
 assert.deepEqual(r,{remainingTripIds:[],hint:'同行資格需由對應主辦人另行確認與撤銷'});
});
test('R6 verified Google applicant name and masked email are reviewer-only',async()=>{
 await identity(430,'applicant@example.test');
 await db.query("update auth.identities set identity_data=identity_data || '{\"full_name\":\"合成申請者\"}'::jsonb where user_id=$1",[id(430)]);
 const i=await invite('group','review'); await accept(430,i);
 const [a]=await as(108,()=>rows('select * from app_list_invite_applications($1)',[i.id]));
 assert.equal(a.nickname,'合成申請者'); assert.equal(a.masked_email,'a***@example.test');
 await as(105,()=>error('select * from app_list_invite_applications($1)',[i.id],'INVITE_FORBIDDEN'));
 await member(431,11,'admin');
 await as(431,()=>error('select * from app_list_invite_applications($1)',[i.id],'INVITE_FORBIDDEN'));
 await identity(432,'nameless@example.test'); await accept(432,i);
 const nameless=(await as(108,()=>rows('select * from app_list_invite_applications($1)',[i.id]))).find(r=>r.id!==a.id);
 assert.equal(nameless.nickname,null); assert.equal(nameless.masked_email,'n***@example.test');
 for(const n of [105,430]) await as(n,()=>assert.rejects(db.query('select applicant_display_name,applicant_masked_email from invite_applications'),e=>e.code==='42501'));
});
test('R7 maintenance revokes sequence operations and unlock restores exact saved ACLs',async()=>{
 await db.exec(`create sequence public.r7_usage_sequence;
 create sequence public.r7_full_sequence;
 create sequence public.r7_ungranted_sequence;
 grant usage on sequence public.r7_usage_sequence to authenticated;
 grant usage,select,update on sequence public.r7_full_sequence to authenticated with grant option;
 create schema r7_sequence_fixture;
 grant usage on schema r7_sequence_fixture to authenticated;
 create sequence r7_sequence_fixture.memo_default;
 alter table public.trip_memos alter column sort_order set default nextval('r7_sequence_fixture.memo_default');
 grant usage on sequence r7_sequence_fixture.memo_default to authenticated;`);
 const acl=()=>rows("select relname,coalesce(relacl,acldefault('s',relowner))::text acl from pg_class where relkind='S' and relnamespace in ('public'::regnamespace,'r7_sequence_fixture'::regnamespace) order by relname");
 const original=await acl();
 await as(101,()=>value("select nextval('public.r7_usage_sequence')")).then(x=>assert.equal(x,1));
 await db.exec('begin');
 try {
  await db.exec(rollback.replace(/^begin;$/m,'').replace(/^commit;$/m,''));
  for(const seq of ['public.r7_usage_sequence','public.r7_full_sequence','public.r7_ungranted_sequence','r7_sequence_fixture.memo_default']) await as(101,async()=>{
   for(const privilege of ['USAGE','SELECT','UPDATE']) assert.equal(await value('select has_sequence_privilege($1,$2,$3)',['authenticated',seq,privilege]),false,`${seq}/${privilege}`);
   for(const q of [`select nextval('${seq}')`,`select setval('${seq}',99)`,`select last_value from ${seq}`]) await denied(q);
  });
  await db.exec(forward.replace(/^begin;$/m,'').replace(/^commit;$/m,''));
  await as(101,()=>denied("select nextval('public.r7_usage_sequence')"));
  const unlock=await readFile(new URL('../../supabase/phase1/maintenance_unlock.sql',import.meta.url),'utf8');
  await db.exec(unlock.replace(/^begin;$/m,'').replace(/^commit;$/m,''));
  assert.deepEqual(await acl(),original);
  await as(101,()=>value("select nextval('r7_sequence_fixture.memo_default')")).then(x=>assert.equal(x,1));
  await as(101,async()=>{
   assert.equal(await value("select nextval('public.r7_usage_sequence')"),2);
   await denied("select setval('public.r7_usage_sequence',99)");
   assert.equal(await value("select setval('public.r7_full_sequence',7)"),7);
   await denied("select nextval('public.r7_ungranted_sequence')");
  });
 } finally {await db.exec('rollback; reset role');}
});
test('rollback retains data, closes Phase1 entry points and reapply preserves new trip flags',async()=>{
 await as(102,()=>value('select app_can_edit_trip($1)',[id(200)])).then(x=>assert.equal(x,true));
 await as(1,()=>value("select app_set_member_status($1,'suspended')",[id(102)]));
 const counts=await rows('select (select count(*) from invitations) invites,(select count(*) from trip_participants) participants,(select count(*) from audit_logs) logs');
 const preserved=await rows('select * from legacy_trip_access order by trip_id,member_id');
 const eligibility=await rows('select id,legacy_eligible from trips order by id');
 await db.exec(rollback);
 assert.deepEqual(await rows('select * from legacy_trip_access order by trip_id,member_id'),preserved);
 for(const n of [1,108,101]) await as(n,async()=>{
  await assert.rejects(db.query('select id from trips'),e=>e.code==='42501');
  await assert.rejects(db.query('select id from trip_members'),e=>e.code==='42501');
  const tables=await rows("select tablename from pg_tables where schemaname='public'");
  for(const {tablename} of tables) await assert.rejects(db.query(`select * from public.${tablename}`),e=>e.code==='42501');
  await assert.rejects(db.query('select app_claim_member_by_verified_email()'),e=>e.code==='42501');
 });
 const unlock=await readFile(new URL('../../supabase/phase1/maintenance_unlock.sql',import.meta.url),'utf8');
 await assert.rejects(db.exec(unlock),e=>e.message==='REAPPLY_PHASE1_REQUIRED');
 await db.exec('rollback');
 assert.equal(await value("select count(*) from pg_policies where tablename='trip_itinerary' and policyname='phase1_future_fence'"),1);
 await as(108,()=>assert.rejects(db.query('select app_trip_role($1)',[id(200)]),e=>e.code==='42501'));
 await as(108,()=>assert.rejects(db.query('select id from invitations'),e=>e.code==='42501'));
 assert.deepEqual(await rows('select (select count(*) from invitations) invites,(select count(*) from trip_participants) participants,(select count(*) from audit_logs) logs'),counts);
 await db.exec(forward);
 await as(101,()=>assert.rejects(db.query('select * from app_trip_summaries()'),e=>e.code==='42501'));
 await db.exec(unlock);
 assert.deepEqual(await rows('select id,legacy_eligible from trips order by id'),eligibility);
 await as(102,async()=>{
  assert.equal(await value('select app_is_active_member()'),false);
  assert.deepEqual(await rows('select id from trips'),[]);
  assert.deepEqual(await rows('select * from app_trip_summaries()'),[]);
 });
 await as(108,()=>value('select app_can_read_trip($1)',[id(202)])).then(x=>assert.equal(x,false));
 assert.equal(await value('select legacy_group_edit from trips where id=$1',[id(200)]),false);
 await as(101,()=>value('select app_trip_role($1)',[id(200)])).then(x=>assert.equal(x,'organizer'));
});
