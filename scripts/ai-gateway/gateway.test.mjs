import test from 'node:test';
import assert from 'node:assert/strict';
import { startGateway,createSource,assertTestEnvironment } from './server.mjs';
import { httpClient } from './client-http.mjs';
import { mcpClient } from './client-mcp.mjs';
import { readOperations, futureOperations } from '../../lib/ai-ops/contracts.ts';
import { executeAppRead } from '../../lib/ai-ops/app.ts';
import { demo } from './demo.mjs';
const input=(source,operation)=>operation==='list_trips'?{}:{tripId:source.tripId,...(operation==='get_itinerary'?{day:2}:{})};
test('explicit mode/source and loopback port restrictions fail closed',async()=>{
 for(const env of [{NODE_ENV:'production'},{VERCEL_ENV:'preview'},{TRIP_RECORD_EXPECTED_ENV:'production'}]) assert.throws(()=>assertTestEnvironment(env));
 assert.doesNotThrow(()=>assertTestEnvironment({NODE_ENV:'test'}));
 const source=await createSource('mock');
 for(const options of [{source},{testMode:true},{testMode:true,source:{mode:'url'}},{testMode:true,source,port:3000},{testMode:true,source,port:3200}]) await assert.rejects(startGateway(options));
 await assert.rejects(createSource('http://127.0.0.1:3000'));
 for(const url of ['http://127.0.0.1:3000','https://example.test','http://localhost:3210']) assert.throws(()=>httpClient(url,'none'));
});
for(const transport of ['HTTP','MCP']) test(`${transport}: five real transport reads, strict fields and all test authorization refusals`,async()=>{
 const source=await createSource('mock'),g=await startGateway({testMode:true,source});let client;
 const make=token=>transport==='HTTP'?httpClient(g.base,token):mcpClient(g.base,token);
 const bind=options=>g.auth.bind('conn-sites',options);
 try {
  const health=await fetch(g.base+'/healthz');assert.deepEqual(await health.json(),{ok:true,mode:'mock'});
  const foreign=await fetch(g.base+'/healthz',{headers:{origin:'https://example.test'}});assert.equal(foreign.status,403);
  if(transport==='MCP') await assert.rejects(make('a'.repeat(64)),/401/);
  else {const unbound=await make('a'.repeat(64)).call('list_trips');assert.equal(unbound.result.error.code,'INVALID_SESSION');}
  client=await make(bind());assert.equal((await client.call('list_trips')).result.error.code,'FORBIDDEN');await client.close();
  const token=bind({operations:[...readOperations]});client=await make(token);
  const getMcp=await fetch(g.base+'/mcp',{headers:{authorization:`Bearer ${token}`,'accept':'text/event-stream'}});assert.equal(getMcp.status,200);assert.match(getMcp.headers.get('content-type'),/^text\/event-stream/);await getMcp.body.cancel();
  if(transport==='MCP') assert.deepEqual((await client.listTools()).tools.map(t=>t.name),[...readOperations]);
  const before=source.fixture.snapshot();
  for(const op of readOperations) {
   const response=await client.call(op,input(source,op));assert.equal(response.result.ok,true,JSON.stringify(response));assert.match(response.requestId,/^[a-f0-9-]{36}$/);
   assert.doesNotMatch(JSON.stringify(response),/SENTINEL|member_id|nickname|email|private|ticket_code/);
  }
  assert.equal(source.fixture.snapshot(),before);
  for(const op of futureOperations) assert.equal((await client.call(op,{})).result.error.code,'WRITE_TOOLS_DISABLED');
  assert.equal((await client.call('unknown',{})).result.error.code,'INVALID_INPUT');
  for(const extra of [{actor:'member'},{channel:'human'},{confirmed:true},{operation:'list_trips'},{role:'owner'}]) assert.equal((await client.call('list_trips',extra)).result.error.code,'INVALID_INPUT');
  assert.equal((await client.call('list_drafts',{tripId:source.fixture.repository.trips[1].trip.id})).result.error.code,'NOT_FOUND');
  const page=await client.call('list_candidates',{tripId:source.tripId,limit:1});assert.ok(page.result.data.nextCursor);
  const drafts=await client.call('list_drafts',{tripId:source.tripId});assert.deepEqual(drafts.result.data.items,[source.fixture.draft]);
  const draftRead=await client.call('get_itinerary',{tripId:source.tripId,day:3,draft:drafts.result.data.items[0]});assert.equal(draftRead.result.data.timed.length,1);
  for(const draft of [{id:source.fixture.port.plansData[0].id,name:'正式方案'},{id:source.fixture.port.plansData[2].id,name:'跨旅程草案'}]) assert.equal((await client.call('get_itinerary',{tripId:source.tripId,day:3,draft})).result.error.code,'NOT_FOUND');
  const f=source.fixture;
  f.repository.trips[0].participants=f.repository.trips[0].participants.filter(p=>p.memberId!==f.context('member').memberId);
  for(const op of readOperations.filter(op=>op!=='list_trips')) assert.equal((await client.call(op,input(source,op))).result.error.code,'FORBIDDEN');
  // Same group summary: no detail rights. Missing date facts means timezone null, never inferred.
  f.repository.trips[0].trip.startLocalDate='';
  const summary=await client.call('list_trips');assert.equal(summary.result.data.items[0].timezone,null);assert.deepEqual(summary.result.data.items[0].availableOperations,['list_trips']);
  f.repository.actors[1].account.id=f.context('uninvited').userId;
  assert.equal((await client.call('list_trips')).result.error.code,'MEMBER_REQUIRED');
  g.auth.revoke('conn-sites');assert.equal((await client.call('list_trips')).result.error.code,'INVALID_SESSION');await client.close();
  client=await make(bind({operations:[...readOperations]}));g.auth.revoke('conn-sites');assert.equal((await client.call('list_trips')).result.error.code,'INVALID_SESSION');await client.close();
  const expired=bind({operations:[...readOperations],ttlMs:-1});
  if(transport==='MCP') await assert.rejects(make(expired),/401/);
  else assert.equal((await make(expired).call('list_trips')).result.error.code,'INVALID_SESSION');
 } finally {await client?.close();await g.close();await source.close();}
});
test('connection revocation during read cannot return data; HTTP envelope rejects extra fields',async()=>{
 const source=await createSource('mock'),g=await startGateway({testMode:true,source});
 try {
  const token=g.auth.bind('conn-sites',{operations:['list_trips']});
  const extra=await fetch(g.base+'/api/ai/v1/operations',{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({operation:'list_trips',input:{},channel:'human'})});assert.equal(extra.status,400);
  const read=source.read;source.read=async i=>{const result=await read(i);g.auth.revoke('conn-sites');return result;};
  assert.equal((await httpClient(g.base,token).call('list_trips')).result.error.code,'INVALID_SESSION');
 } finally {await g.close();}
});
test('real App MCP refusal remains unchanged, including write inputs',async()=>{
 for(const operation of ['list_trips','list_drafts','add_candidates']) assert.deepEqual(await executeAppRead(new Request('http://internal.invalid'),{operation},'mcp'),{ok:false,error:{code:'MCP_GRANT_REQUIRED',status:403}});
});
test('one-command demo verifies shared rename, draft, independent revocation and port cleanup',async()=>{await demo('mock');});
test('MCP connection revoke leaves HTTP usable; in-flight MCP revoke refuses the result',async()=>{
 const source=await createSource('mock'),g=await startGateway({testMode:true,source});let mcp;
 try {
  const a=g.auth.bind('conn-sites',{operations:['list_trips']}),b=g.auth.bind('conn-claude',{operations:['list_trips']});
  const http=httpClient(g.base,a);mcp=await mcpClient(g.base,b);
  const read=source.read;source.read=async i=>{const result=await read(i);g.auth.revoke('conn-claude');return result;};
  assert.equal((await mcp.call('list_trips')).result.error.code,'INVALID_SESSION');
  assert.equal((await http.call('list_trips')).result.ok,true);
  assert.equal((await mcp.call('list_trips')).result.error.code,'INVALID_SESSION');
 } finally {await mcp?.close();await g.close();}
});
