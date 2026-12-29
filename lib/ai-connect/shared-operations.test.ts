import test from 'node:test';
import assert from 'node:assert/strict';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {ReadConnection} from './handler.ts';
import {runOperation,operationsHandler} from './operations.ts';
import {mcpHandler} from './mcp.ts';
import {mockFixture,id} from '../../scripts/ai-ops/mock.ts';
import {collaborationPreset,isCollaborationPreset} from './shared-preset.ts';
import {OAuthStore} from './oauth.ts';
import {oauthEndpoint} from './http.ts';
const trip=id(80),proposal=id(90),grant=id(1);
const input={tripId:trip,itemId:proposal,expectedVersion:1,requestId:id(91),patch:{status:'booked'}};
function fixture(ready=true) {
 const calls:string[]=[];let checks=0;
 const c={grant:{id:grant,user_id:grant,member_id:grant,version:1,trip_ids:[trip],operations:['get_shared_summary','propose_shared_update']},
  context:mockFixture().context('organizer'),port:{},client:{async rpc(name:string){calls.push(name);return {data:name==='ai_connect_proposals_supported'?(ready?['propose_shared_update']:[]):name==='app_mates_propose'?{id:proposal,status:'pending'}:{items:[],participants:[],planner:null},error:null};}} as unknown as SupabaseClient,async recheck(){checks++;}} as ReadConnection;
 return {c,calls,checks:()=>checks};
}
const env={AI_CONNECT_ENABLED:'true',AI_CONNECT_ORIGIN:'https://synthetic.invalid',AI_CONNECT_WRITES_ENABLED:'true'};
async function configured(run:()=>Promise<void>) {const old=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);try{await run();}finally{for(const [k,v] of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;}}
const headers={authorization:'Bearer '+'a'.repeat(43),'content-type':'application/json',accept:'application/json, text/event-stream'};
test('remote operations enforce trip/scope/backend/flag and final recheck, return pending preview URL only',()=>configured(async()=>{
 const f=fixture(),r=await runOperation(f.c,'propose_shared_update',input,env.AI_CONNECT_ORIGIN);
 assert.deepEqual(r,{ok:true,data:{status:'pending',proposalId:proposal,confirmationUrl:`${env.AI_CONNECT_ORIGIN}/trip/${trip}/shared-proposals/${proposal}`}});
 assert.deepEqual(f.calls,['ai_connect_proposals_supported','app_mates_propose']);assert.equal(f.checks(),1);
 await runOperation(f.c,'get_shared_summary',{tripId:trip},env.AI_CONNECT_ORIGIN);assert.equal(f.checks(),2);
 await assert.rejects(runOperation(f.c,'propose_shared_update',{...input,tripId:id(99)},env.AI_CONNECT_ORIGIN),/NOT_FOUND/);
 f.c.grant.operations=['get_shared_summary'];await assert.rejects(runOperation(f.c,'propose_shared_update',input,env.AI_CONNECT_ORIGIN),/FORBIDDEN/);
 await assert.rejects(runOperation(fixture(false).c,'propose_shared_update',input,env.AI_CONNECT_ORIGIN),/WRITE_TOOLS_DISABLED/);
 process.env.AI_CONNECT_WRITES_ENABLED='false';await assert.rejects(runOperation(fixture().c,'propose_shared_update',input,env.AI_CONNECT_ORIGIN),/WRITE_TOOLS_DISABLED/);
}));
test('MCP lists/calls new tools through same service; HTTP gives the same pending response',()=>configured(async()=>{
 for(const ready of [false,true]) {
  const f=fixture(ready),handler=mcpHandler({async resolve(){return f.c;}});
  const list=await handler(new Request(env.AI_CONNECT_ORIGIN+'/api/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list',params:{}})}));
  assert.deepEqual((await list.json()).result.tools.map((t:{name:string})=>t.name),ready?['get_shared_summary','propose_shared_update']:[]);
  if(ready) {
   const call=await handler(new Request(env.AI_CONNECT_ORIGIN+'/api/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'propose_shared_update',arguments:input}})}));
   const body=await call.json();assert.equal(JSON.parse(body.result.content[0].text).data.proposalId,proposal);
  }
 }
 const f=fixture(),response=await operationsHandler({async resolve(){return f.c;}})(new Request(env.AI_CONNECT_ORIGIN+'/api/ai/operations',{method:'POST',headers,body:JSON.stringify({operation:'propose_shared_update',input})}));
 assert.equal(response.status,200);assert.equal((await response.json()).data.proposalId,proposal);
}));
test('one trip preset is exact and never contains finance, private data or new-trip capability',()=>{
 const p=collaborationPreset(trip);assert.equal(isCollaborationPreset(p),true);
 assert.deepEqual(p.operations,['list_trips','get_itinerary','get_shared_summary','propose_shared_update']);
 for(const bad of [{...p,tripIds:[trip,id(99)]},{...p,operations:[...p.operations,'add_expense']},{...p,grantMode:'accessible'},{...p,excludedTripIds:[id(99)]}])assert.equal(isCollaborationPreset(bad),false);
});
test('discovery adds shared proposal only for enabled writes, configured backend and DB capability',()=>configured(async()=>{
 const backend={AI_CONNECT_BROKER_DATABASE_URL:'postgresql://synthetic@127.0.0.1/synthetic',AI_CONNECT_SUPABASE_URL:'https://synthetic.example.test',AI_CONNECT_SUPABASE_ANON_KEY:'sb_publishable_synthetic',AI_CONNECT_SUPABASE_JWT_SECRET:'s'.repeat(32)};
 const old=Object.fromEntries(Object.keys(backend).map(k=>[k,process.env[k]]));Object.assign(process.env,backend);
 try {
  for(const ready of [false,true]) {
   const store=new OAuthStore({async transaction(run){return run({async query(){return {rows:[{operations:ready?['propose_shared_update']:[]}]};}});}});
   const r=await oauthEndpoint(new Request(env.AI_CONNECT_ORIGIN+'/.well-known/oauth-authorization-server'),'metadata',{store});
   assert.equal((await r.json()).trip_record_proposals_supported.includes('propose_shared_update'),ready);
  }
 }finally{for(const [k,v] of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;}
}));
test('shared conflict and rejected input are stable errors with no provider details',async()=>{
 const {operationError}=await import('./operations.ts');
 assert.deepEqual(operationError(new Error('WRITE_TOOLS_DISABLED')),{code:'WRITE_TOOLS_DISABLED',status:403});
 assert.deepEqual(operationError(new Error('MATES_CONFLICT')),{code:'MATES_CONFLICT',status:409});
 assert.deepEqual(operationError(new Error('MATES_SOURCE_EDIT_REQUIRED')),{code:'MATES_SOURCE_EDIT_REQUIRED',status:400});
 assert.deepEqual(operationError(new Error('MATES_PRIVATE_OR_INVALID')),{code:'MATES_PRIVATE_OR_INVALID',status:400});
 assert.deepEqual(operationError(new Error('synthetic database internal detail')),{code:'OPERATION_REFUSED',status:503});
});

test('shared read discovery follows migration readiness independently of writes, failing closed on DB errors',()=>configured(async()=>{
 for(const writes of [false,true])for(const ready of [false,true,'error'] as const)for(const action of ['metadata','resource'] as const) {
  process.env.AI_CONNECT_WRITES_ENABLED=String(writes);
  let calls=0;
  const store=new OAuthStore({async transaction(run){calls++;if(ready==='error')throw new Error('synthetic unavailable');return run({async query(){return {rows:[{operations:ready?['propose_shared_update']:[]}]};}});}});
  const response=await oauthEndpoint(new Request(env.AI_CONNECT_ORIGIN+'/.well-known/'+action),action,{store});
  assert.equal(response.status,200);const body=await response.json();
  assert.equal(body.scopes_supported.includes('get_shared_summary'),ready===true,`${action}, writes=${writes}, ready=${ready}`);
  assert.equal(calls,1);
  if(!writes)assert.equal(body.scopes_supported.includes('propose_shared_update'),false);
 }
}));
