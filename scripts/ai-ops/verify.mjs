import assert from 'node:assert/strict';
/** Shared oracle for real p and PGlite. Independent expected values, no secrets printed. */
export async function verifyScenario(runner, report=console.log) {
 const f=runner.fixture;
 const data=r=>{assert.equal(r.ok,true);return r.data;};
 const error=(r,code)=>{assert.equal(r.ok,false);assert.equal(r.error.code,code);};
 const check=async(name,fn)=>{try {await fn();report(`PASS AI_OPS_${name}`);} catch(e) {report(`FAIL AI_OPS_${name}`);throw e;}};
 const before=await runner.snapshot();
 for(const role of ['organizer','member']) await check(role.toUpperCase()+'_FLOW',async()=>{
  const trips=data(await runner.read(role,{operation:'list_trips'}));
  const trip=trips.items.find(t=>t.id===f.trip);assert.ok(trip);
  assert.equal(trip.name,'合成韓國行');assert.equal(trip.timezone,'Asia/Seoul');assert.equal(trip.startDate,'2035-01-16');
  assert.deepEqual(trip.availableOperations,['list_trips','get_itinerary','list_candidates','get_vote_summary']);
  const itinerary=data(await runner.read(role,{operation:'get_itinerary',tripId:f.trip,day:2}));
  assert.equal(itinerary.date,'2035-01-17');assert.deepEqual(itinerary.timed.map(i=>i.id),[f.items[0]]);assert.deepEqual(itinerary.timeTbd.map(i=>i.id),[f.items[1]]);
  const candidates=data(await runner.read(role,{operation:'list_candidates',tripId:f.trip}));
  assert.deepEqual(candidates.items.map(c=>c.id),f.candidates);
  assert.deepEqual(candidates.items.map(c=>c.name),['合成景福宮','合成市場','合成咖啡']);
  const votes=data(await runner.read(role,{operation:'get_vote_summary',tripId:f.trip}));
  assert.deepEqual(votes.items[0],{candidateId:f.candidates[0],counts:{'3':1,'2':0,'0':1,'-1':0,'-3':0},score:3,validVoteCount:2,eligibleCount:2});
  assert.doesNotMatch(JSON.stringify([trips,itinerary,candidates,votes]),/SENTINEL|member_id|nickname|email|source|note|diary|ticket|preferences/);
  const first=data(await runner.read(role,{operation:'list_candidates',tripId:f.trip,limit:1}));assert.ok(first.nextCursor);
  const rest=data(await runner.read(role,{operation:'list_candidates',tripId:f.trip,limit:2,cursor:first.nextCursor}));
  assert.deepEqual([...first.items,...rest.items],candidates.items);assert.equal(rest.nextCursor,null);
 });
 await check('SUMMARY_ONLY',async()=>{
  const trips=data(await runner.read('summary',{operation:'list_trips'}));
  assert.deepEqual(trips.items.find(t=>t.id===f.trip)?.availableOperations,['list_trips']);
  for(const operation of ['get_itinerary','list_candidates','get_vote_summary']) error(await runner.read('summary',{operation,tripId:f.trip,...(operation==='get_itinerary'?{day:2}:{})}),'FORBIDDEN');
 });
 await check('HIDDEN_REVOKED_ACCOUNT_SWITCH',async()=>{
  for(const role of ['uninvited','revoked']) {
   assert.ok(!data(await runner.read(role,{operation:'list_trips'})).items.some(t=>t.id===f.trip));
   for(const tripId of [f.trip,'40000000-0000-4000-8000-999999999999']) error(await runner.read(role,{operation:'get_itinerary',tripId,day:2}),'NOT_FOUND');
  }
  data(await runner.read('member',{operation:'get_itinerary',tripId:f.trip,day:2}));
 });
 await check('DRAFT_CROSS_TRIP',async()=>{
  const draft=data(await runner.read('member',{operation:'get_itinerary',tripId:f.trip,day:2,draft:{id:f.draft,name:'雨天草案'}}));
  assert.deepEqual(draft.timed.map(i=>i.id),[f.items[2]]);
  for(const d of [{id:f.crossDraft,name:'跨旅程草案'},{id:f.official,name:'正式方案'},{id:f.draft,name:'錯誤名稱'}]) error(await runner.read('member',{operation:'get_itinerary',tripId:f.trip,day:2,draft:d}),'NOT_FOUND');
  error(await runner.read('member',{operation:'list_candidates',tripId:f.secondTrip}),'NOT_FOUND');
 });
 await check('MCP_WRITES_DISABLED',async()=>{
  error(await runner.read('organizer',{operation:'list_trips'},'mcp'),'MCP_GRANT_REQUIRED');
  for(const operation of ['add_candidates','create_plan_draft','list_activity','undo_action']) error(await runner.read('organizer',{operation}),'WRITE_TOOLS_DISABLED');
 });
 if(runner.setMemberStatus) await check('LIVE_MEMBERSHIP_RECHECK',async()=>{
  try {
   await runner.setMemberStatus('suspended');error(await runner.read('member',{operation:'list_candidates',tripId:f.trip}),'MEMBER_REQUIRED');
   const summary=data(await runner.read('organizer',{operation:'get_vote_summary',tripId:f.trip}));
   assert.deepEqual(summary.items[0],{candidateId:f.candidates[0],counts:{'3':1,'2':0,'0':0,'-1':0,'-3':0},score:3,validVoteCount:1,eligibleCount:1});
  }
  finally {await runner.setMemberStatus('active');}
  data(await runner.read('member',{operation:'list_candidates',tripId:f.trip}));
 });
 await check('SNAPSHOT_UNCHANGED',async()=>assert.deepEqual(await runner.snapshot(),before));
}
