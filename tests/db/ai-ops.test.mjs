import test from 'node:test';
import assert from 'node:assert/strict';
import { pgliteFixture } from '../../scripts/ai-ops/pglite.mjs';
import { sessionRead } from '../../scripts/ai-ops/session.ts';
import { extraIds, scenarioExtraSql } from '../../scripts/ai-ops/scenario.mjs';
import { verifyScenario } from '../../scripts/ai-ops/verify.mjs';
test('AI operations: caller-session adapter, existing RLS/RPCs, all scenarios and unchanged data', async () => {
 const f=await pgliteFixture({disposableReal:true});
 try {
  const report=[];
  const runner={fixture:f.fixture,snapshot:f.snapshot,read:(role,input,channel)=>sessionRead(f.client(role),`offline-${f.fixture.actors[['organizer','member','summary','uninvited','revoked'].indexOf(role)].user}`,input,channel),
   setMemberStatus:status=>f.db.query('update trip_members set status=$1 where id=$2',[status,f.fixture.actors[1].member])};
  await verifyScenario(runner,line=>report.push(line));
  assert.deepEqual(report,['ORGANIZER_FLOW','MEMBER_FLOW','DAY_ZERO_FIXED_RECYCLE','SUMMARY_ONLY','HIDDEN_REVOKED_ACCOUNT_SWITCH','DRAFT_CROSS_TRIP','MCP_WRITES_DISABLED','LIVE_MEMBERSHIP_RECHECK','SNAPSHOT_UNCHANGED'].map(name=>'PASS AI_OPS_'+name));
  const result=await runner.read('summary',{operation:'list_trips'});
  assert.equal(result.data.items[0].startDate,'2035-01-16');
  assert.equal(result.data.items[0].timezone,null,'existing summary projection has no timezone; never invent one');
  // Independent DB-level RLS evidence: raw trips are hidden to summary viewers;
  // private notes belong only to their author; definer draft RPC still enforces relation.
  const as=async(role,sql,args=[])=>{
   const actor=f.fixture.actors[['organizer','member','summary','uninvited','revoked'].indexOf(role)];
   await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role:'authenticated'})]);
   await f.db.exec('set role authenticated');
   try{return (await f.db.query(sql,args)).rows;}finally{await f.db.exec('reset role');}
  };
  assert.deepEqual(await as('summary','select id from trips where id=$1',[f.fixture.trip]),[]);
  assert.deepEqual(await as('organizer','select note from candidate_private_notes where trip_id=$1',[f.fixture.trip]),[]);
  assert.equal((await as('member','select note from candidate_private_notes where trip_id=$1',[f.fixture.trip])).length,1);
  assert.deepEqual(await as('uninvited','select * from app_pretrip_items($1)',[f.fixture.trip]),[]);
  assert.equal((await as('organizer','select * from app_pretrip_voters($1)',[f.fixture.trip])).length,2);
  // Permanent recycle RLS regression: physical candidate and votes exist, but neither
  // organizer nor member can read them, including the service's vote summaries.
  const deleted=extraIds(f.fixture).deleted;
  assert.equal((await f.db.query('select id from trip_bucket_list where id=$1 and deleted_at is not null',[deleted])).rows.length,1);
  assert.equal((await f.db.query('select * from candidate_votes where candidate_id=$1',[deleted])).rows.length,2);
  for(const role of ['organizer','member']) {
   assert.deepEqual(await as(role,'select id from trip_bucket_list where id=$1',[deleted]),[]);
   assert.deepEqual(await as(role,'select * from candidate_votes where candidate_id=$1',[deleted]),[]);
   for(const operation of ['list_candidates','get_vote_summary']) {
    const result=await runner.read(role,{operation,tripId:f.fixture.trip});assert.equal(result.ok,true);
    assert.deepEqual(result.data.items.map(i=>i.id??i.candidateId),f.fixture.candidates);
   }
   assert.equal((await as(role,'select booking_code,e_ticket_no from booking_private_details where owner_member_id=$1',[f.fixture.actors[role==='organizer'?0:1].member])).length,1,'private canaries really are readable to their owner');
  }
  const beforeRepeat=await f.snapshot();
  await assert.rejects(f.db.exec(scenarioExtraSql(f.fixture)),/duplicate key/);
  await f.db.exec('rollback');
  assert.deepEqual(await f.snapshot(),beforeRepeat,'repeat seed-extra refuses without duplicating or changing rows');
  assert.deepEqual(await sessionRead(f.client('member'),'offline-wrong-session',{operation:'list_trips'}),{ok:false,error:{code:'INVALID_SESSION',status:401}});
 } finally {await f.db.close();}
});


test('seed-extra extends an existing schema:1 seed atomically; old candidate IDs and votes survive', async () => {
 const f=await pgliteFixture({disposableReal:true,extras:false});
 try {
  const candidates=(await f.db.query('select id,title from trip_bucket_list order by id')).rows;
  const votes=(await f.db.query('select * from candidate_votes order by candidate_id,member_id')).rows;
  await f.db.exec(scenarioExtraSql(f.fixture));
  for(const row of candidates) assert.deepEqual((await f.db.query('select id,title from trip_bucket_list where id=$1',[row.id])).rows,[row]);
  for(const row of votes) assert.deepEqual((await f.db.query('select * from candidate_votes where candidate_id=$1 and member_id=$2',[row.candidate_id,row.member_id])).rows,[row]);
  const result=await sessionRead(f.client('member'),`offline-${f.fixture.actors[1].user}`,{operation:'get_itinerary',tripId:f.fixture.trip,day:0});
  assert.equal(result.ok,true);assert.equal(result.data.date,'2035-01-16');assert.equal(result.data.fixed.length,2);
  const before=await f.snapshot();
  await assert.rejects(f.db.exec(scenarioExtraSql(f.fixture)),/duplicate key/);
  await f.db.exec('rollback');assert.deepEqual(await f.snapshot(),before);
 } finally {await f.db.close();}
});
