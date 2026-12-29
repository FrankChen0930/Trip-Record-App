import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import type {SupabaseClient} from '@supabase/supabase-js';
import {authorizationInput,oauthConfig,operations,enabledOperations,OAuthStore} from './oauth.ts';
import {consentPreview,oauthEndpoint} from './http.ts';
import {defaultConsent,consentDisabledReason} from './consent-options.ts';
import {unifiedSchemas,tier2Operations} from './unified-input.ts';
import {mcpHandler,mcpTools} from './mcp.ts';
import {operationsHandler,runOperation} from './operations.ts';
import type {ReadConnection} from './handler.ts';
import {mockFixture,id} from '../../scripts/ai-ops/mock.ts';
const env={AI_CONNECT_ENABLED:'true',AI_CONNECT_WRITES_ENABLED:'true',AI_CONNECT_ORIGIN:'https://synthetic.invalid',AI_CONNECT_ALLOWED_REDIRECT_URIS:'https://callback.example.test/oauth'};
const config=oauthConfig(env),trip=id(80);
const query=()=>new URLSearchParams({client_id:id(1),redirect_uri:config.redirects[0],response_type:'code',code_challenge:'x'.repeat(43),code_challenge_method:'S256',resource:config.resource});
async function configured(run:()=>Promise<void>){const old=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);try{await run();}finally{for(const [k,v] of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;}}
const backed=[...tier2Operations,'add_expense','propose_shared_update'];
test('missing/umbrella scope resolves enabled superset; explicit old scope stays exact',()=>{
 for(const scope of [undefined,'trip_record','trip_record list_trips']){const q=query();if(scope)q.set('scope',scope);assert.deepEqual(authorizationInput(q,config,true).scopes,[...operations]);}
 for(const scope of [undefined,'','   ']){const q=query();if(scope!==undefined)q.set('scope',scope);assert.throws(()=>authorizationInput(q,config),/invalid_scope/);}
 const old=query();old.set('scope','list_trips get_itinerary');assert.deepEqual(authorizationInput(old,config).scopes,['list_trips','get_itinerary']);
 const bad=query();bad.set('scope','trip_record admin');assert.throws(()=>authorizationInput(bad,config));
});
test('first click connects all enabled operations, accessible future trips and direct mode; trip changes need no apply',()=>configured(async()=>{
 let captured:Record<string,unknown>|undefined;
 const client={rpc(name:string,args?:Record<string,unknown>){
  if(name==='app_trip_summaries'){const q={select:()=>q,order:()=>q,limit:async()=>({data:[{id:trip,name:'合成旅程'}],error:null})};return q;}
  if(name==='ai_connect_proposals_supported')return Promise.resolve({data:backed,error:null});
  assert.equal(name,'ai_connect_authorize');captured=args;return Promise.resolve({data:id(3),error:null});
 }} as unknown as SupabaseClient;
 const dependencies={store:{async client(){return {name:'合成連線',unified_scope_default:true};}} as unknown as OAuthStore,authenticate:async()=>({userId:id(2),memberId:id(3),client})};
 const preview=await consentPreview(new Request(config.issuer+'/api/ai/connect/consent?'+query()),dependencies);
 assert.equal(preview.status,200);const data=await preview.json();
 assert.deepEqual(data.operations,enabledOperations(backed,true));assert.equal(data.expiresInDays,null);
 const defaults=defaultConsent(data.operations);
 assert.equal(consentDisabledReason(false,defaults.operations,defaults.grantMode,defaults.tripIds),'');
 assert.ok(consentDisabledReason(false,defaults.operations,'trips',[]));
 assert.equal(consentDisabledReason(false,defaults.operations,'trips',[trip]),'');
 const response=await oauthEndpoint(new Request(config.issuer+'/api/ai/connect/consent',{method:'POST',headers:{origin:config.issuer,'content-type':'application/json'},body:JSON.stringify({query:query().toString(),...defaults})}),'consent',dependencies);
 assert.equal(response.status,200);assert.equal(captured?.p_mode,'accessible');assert.equal(captured?.p_write_mode,'direct');assert.deepEqual(captured?.p_trips,[]);assert.deepEqual(captured?.p_operations,data.operations);
 // Server has the same defaults even if a client omits the advanced fields.
 const minimal=await oauthEndpoint(new Request(config.issuer+'/api/ai/connect/consent',{method:'POST',headers:{origin:config.issuer,'content-type':'application/json'},body:JSON.stringify({query:query().toString()})}),'consent',dependencies);
 assert.equal(minimal.status,200);assert.deepEqual(captured?.p_operations,data.operations);
}));
function connection(mode:'direct'|'propose'|'read_only'='direct',failure?:string){
 let checks=0;const calls:string[]=[];
 const c={grant:{id:id(1),user_id:id(2),member_id:id(3),version:1,trip_ids:[trip],operations:enabledOperations(backed,true),write_mode:mode},context:mockFixture().context('organizer'),port:{},client:{async rpc(name:string,args:Record<string,unknown>){calls.push(name);if(name==='ai_connect_proposals_supported')return {data:backed,error:null};if(failure)return {data:null,error:{message:failure}};return {data:mode==='propose'?{status:'pending',authorizationId:id(5)}:{status:'applied',operationId:id(5),operation:args.p_operation,tripId:trip,tripVersion:1,createdIds:[id(6)]},error:null};}} as unknown as SupabaseClient,async recheck(){checks++;}} as ReadConnection;
 return {c,calls,checks:()=>checks};
}
const input={scope:{tripId:trip,requestId:'synthetic-once'},candidates:[{clientRef:'a',name:'合成候選',category:'restaurant'}],selectedRefs:['a']};
const headers={authorization:'Bearer '+'a'.repeat(43),'content-type':'application/json',accept:'application/json, text/event-stream'};
test('HTTP and MCP return identical direct receipts and conflict codes; proposal mode supplies confirmation URL',()=>configured(async()=>{
 for(const failure of [undefined,'VERSION_CONFLICT']){
  const f=connection('direct',failure);
  const http=await operationsHandler({async resolve(){return f.c;}})(new Request(config.issuer+'/api/ai/v1/operations',{method:'POST',headers,body:JSON.stringify({operation:'add_candidates',input})}));const h=await http.json();delete h.requestId;
  const mcp=await mcpHandler({async resolve(){return f.c;}})(new Request(config.issuer+'/api/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'add_candidates',arguments:input}})}));const m=await mcp.json();
  assert.deepEqual(JSON.parse(m.result.content[0].text),h);assert.equal(http.status,failure?409:200);
  if(!failure)assert.equal(f.checks(),2);
 }
 const proposal=await runOperation(connection('propose').c,'add_candidates',input,config.issuer);
 assert.equal((proposal.data as {confirmationUrl:string}).confirmationUrl,`${config.issuer}/trip/${trip}/ai-confirm/${id(5)}`);
 const readOnly=connection('read_only');await assert.rejects(runOperation(readOnly.c,'add_candidates',input,config.issuer),/FORBIDDEN/);assert.deepEqual(readOnly.calls,[]);
 const list=await mcpHandler({async resolve(){return readOnly.c;}})(new Request(config.issuer+'/api/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list',params:{}})}));
 assert.ok((await list.json()).result.tools.every((t:{name:string})=>!(tier2Operations as readonly string[]).includes(t.name)));
}));
test('SQL and MCP publish identical tier2 JSON Schemas, including strict unknown-key rejection',async()=>{
 const sql=await readFile(new URL('../../supabase/production/ai/07_unified_ai.sql',import.meta.url),'utf8');
 const schemas=Object.fromEntries([...sql.matchAll(/insert into ai_unified.schemas values\('([^']+)','(.+)'\);/g)].map(m=>[m[1],JSON.parse(m[2].replaceAll("''","'"))]));
 assert.deepEqual(schemas,unifiedSchemas);
 for(const op of tier2Operations){const schema=mcpTools.find(t=>t.name===op)!.inputSchema;assert.deepEqual(schema,unifiedSchemas[op]);assert.equal(schema.additionalProperties,false);}
 assert.equal(new Set(mcpTools.map(t=>t.name)).size,mcpTools.length);
});
test('assignee and planner memberId is a target reference; other tools cannot accept it as actor identity',()=>configured(async()=>{
 for(const op of ['assign_owner','set_planner']){const f=connection();const r=await runOperation(f.c,op,{scope:{tripId:trip,requestId:'synthetic-target'},memberId:id(11),expectedVersion:0,...(op==='assign_owner'?{itemId:id(20)}:{})},config.issuer);assert.equal(r.ok,true);assert.deepEqual(f.calls,['ai_unified_operation']);}
 await assert.rejects(runOperation(connection().c,'add_candidates',{...input,memberId:id(11)},config.issuer),/INVALID_INPUT/);
}));
test('completed create-trip undo can replay its own receipt after the trip disappears and rechecks all connection facts',()=>configured(async()=>{
 const f=connection();let removed:string|undefined;
 f.c.grant.trip_ids=[];
 f.c.client={async rpc(name:string){assert.equal(name,'ai_unified_operation');return {data:{status:'applied',operation:'undo_operation',operationId:id(90),tripId:trip,tripVersion:2,tripRemoved:true},error:null};}} as unknown as SupabaseClient;
 f.c.recheck=async options=>{removed=options?.removedTripId;};
 const result=await runOperation(f.c,'undo_operation',{scope:{tripId:trip,requestId:'synthetic-undo-replay'},operationId:id(91)},config.issuer);
 assert.equal(result.ok,true);assert.equal(removed,trip);
 f.c.recheck=async()=>{throw new Error('CONNECTION_CHANGED');};
 await assert.rejects(runOperation(f.c,'undo_operation',{scope:{tripId:trip,requestId:'synthetic-undo-replay'},operationId:id(91)},config.issuer),/CONNECTION_CHANGED/);
}));

test('legacy spectator collaboration reaches the mates SQL guard over HTTP and MCP, while source writes require App edit rights',()=>configured(async()=>{
 for(const operation of ['assign_owner','claim_owner','set_planner','set_booking_status','undo_operation']){
  const f=connection();f.c.context=mockFixture().context('summary');
  const args={scope:{tripId:trip,requestId:'synthetic-legacy'},...(operation==='undo_operation'?{operationId:id(91)}:{expectedVersion:1,...(operation==='set_planner'?{memberId:id(11)}:{itemId:id(90)}),...(operation==='assign_owner'?{memberId:id(11)}:{}),...(operation==='set_booking_status'?{status:'booked'}:{})})};
  const http=await operationsHandler({async resolve(){return f.c;}})(new Request(config.issuer+'/api/ai/v1/operations',{method:'POST',headers,body:JSON.stringify({operation,input:args})}));
  assert.equal(http.status,200);assert.equal((await http.json()).data.operation,operation);
  const mcp=await mcpHandler({async resolve(){return f.c;}})(new Request(config.issuer+'/api/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:operation,arguments:args}})}));
  assert.equal(JSON.parse((await mcp.json()).result.content[0].text).ok,true);
  assert.deepEqual(f.calls,['ai_unified_operation','ai_unified_operation']);
 }
 const f=connection();f.c.context=mockFixture().context('summary');
 await assert.rejects(runOperation(f.c,'add_candidates',input,config.issuer));assert.deepEqual(f.calls,[]);
}));

test('activity dispatch uses the explicit consent marker, even when a migrated grant has write_mode',()=>configured(async()=>{
 const old=connection('propose');
 await assert.rejects(runOperation(old.c,'list_activity',{tripId:trip},config.issuer),/INVALID_INPUT/);
 assert.deepEqual(old.calls,[]);
 const fresh=connection();fresh.c.grant.unified_activity=true;
 await runOperation(fresh.c,'list_activity',{tripId:trip},config.issuer);
 assert.deepEqual(fresh.calls,['ai_unified_activity']);
}));
