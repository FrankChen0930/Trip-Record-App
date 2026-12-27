import test from 'node:test';
import assert from 'node:assert/strict';
import { pgliteFixture } from '../../scripts/ai-ops/pglite.mjs';
import { sessionRead } from '../../scripts/ai-ops/session.ts';
import { verifyScenario } from '../../scripts/ai-ops/verify.mjs';
test('AI operations: caller-session adapter, existing RLS/RPCs, all scenarios and unchanged data', async () => {
 const f=await pgliteFixture({disposableReal:true});
 try {
  const report=[];
  const runner={fixture:f.fixture,snapshot:f.snapshot,read:(role,input,channel)=>sessionRead(f.client(role),`offline-${f.fixture.actors[['organizer','member','summary','uninvited','revoked'].indexOf(role)].user}`,input,channel),
   setMemberStatus:status=>f.db.query('update trip_members set status=$1 where id=$2',[status,f.fixture.actors[1].member])};
  await verifyScenario(runner,line=>report.push(line));
  assert.deepEqual(report,['ORGANIZER_FLOW','MEMBER_FLOW','SUMMARY_ONLY','HIDDEN_REVOKED_ACCOUNT_SWITCH','DRAFT_CROSS_TRIP','MCP_WRITES_DISABLED','LIVE_MEMBERSHIP_RECHECK','SNAPSHOT_UNCHANGED'].map(name=>'PASS AI_OPS_'+name));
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
  assert.deepEqual(await sessionRead(f.client('member'),'offline-wrong-session',{operation:'list_trips'}),{ok:false,error:{code:'INVALID_SESSION',status:401}});
 } finally {await f.db.close();}
});
