import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeDemoArgs } from './write-demo.mjs';
import { writeFixture } from './write-fixture.mjs';
import { verifyWriteBoundaries } from './write-boundaries.mjs';
import { writeScenario } from './write-scenario.mjs';
test('demo accepts only explicit mock or exact p; no URL, role or external channel override',()=>{
 assert.equal(writeDemoArgs(['--layer','mock']),'mock');assert.equal(writeDemoArgs(['--layer','p']),'p');
 for(const args of [[],['--layer','c'],['--layer','b'],['--url','http://127.0.0.1:3000'],['--layer','p','--as','owner']]) assert.throws(()=>writeDemoArgs(args),/P4B2_ARGS/);
});
test('supported demo is repeatable on one synthetic fixture; core draft stays visibly blocked',async()=>{
 const f=await writeFixture();
 try {
  const r={...f,concurrent:false,protectCandidate:id=>f.db.query('insert into candidate_votes(trip_id,candidate_id,member_id,preference) values($1,$2,$3,0)',[f.fixture.trip,id,f.fixture.actors[1].member])};
  const summaries=[];
  for(let n=0;n<2;n++) summaries.push(await writeScenario(r,{emit:()=>{}}));
  for(const s of summaries) {assert.equal(s.coreDemoComplete,false);assert.equal(s.B,null);assert.deepEqual(s.draftStops,[]);assert.equal(s.officialPlanDiff,0);assert.deepEqual(s.mixed,{removed:2,protected:1,reasons:['voted']});assert.equal(s.resendFullReceiptEqual,true);}
  assert.equal(summaries[1].candidates.before,summaries[0].candidates.final);
  await verifyWriteBoundaries({...r,expireConfirmation:id=>f.db.query("update ai_ops_p4b2.confirmations set expires_at=now()-interval '1 second' where id=$1 and trip=$2 and result is null",[id,f.fixture.trip]),setMemberStatus:status=>f.db.query('update trip_members set status=$1 where id=$2',[status,f.fixture.actors[1].member])});
 } finally {await f.close();}
});
