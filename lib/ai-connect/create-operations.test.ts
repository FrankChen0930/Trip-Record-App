import test from 'node:test';
import assert from 'node:assert/strict';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {ReadConnection} from './handler.ts';
import {runOperation} from './operations.ts';
import {id as syntheticId,mockFixture} from '../../scripts/ai-ops/mock.ts';
import {mcpHandler} from './mcp.ts';
const id='44000000-0000-4000-8000-000000000001';
const input={requestId:'synthetic',name:'合成旅行',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Seoul'};
function fixture(ops=['create_trip']) {
 let calls=0,rechecks=0;
 const c={grant:{id,user_id:id,member_id:id,version:1,trip_ids:[],operations:ops},context:mockFixture().context('organizer'),port:{},client:{rpc(name:string,args:Record<string,unknown>){if(name==='ai_connect_proposals_supported') return Promise.resolve({data:['create_trip','add_flight','add_lodging','add_expense','add_candidates','create_plan_draft'],error:null});assert.equal(name,'ai_create_proposal');assert.equal(args.p_action,'prepare');assert.equal(args.p_grant,id);calls++;return Promise.resolve({data:{id},error:null});}} as unknown as SupabaseClient,async recheck(){rechecks++;}} as ReadConnection;
 return {c,counts:()=>({calls,rechecks})};
}
test('prepare only, zero-trip creation, exact confirmation URL and one final recheck',async()=>{
 const old=process.env.AI_CONNECT_WRITES_ENABLED;process.env.AI_CONNECT_WRITES_ENABLED='true';
 try {const f=fixture();assert.deepEqual(await runOperation(f.c,'create_trip',input,'https://synthetic.invalid'),{ok:true,data:{status:'pending',authorizationId:id,confirmationUrl:`https://synthetic.invalid/ai-confirm/${id}`}});assert.deepEqual(f.counts(),{calls:1,rechecks:1});
 await assert.rejects(runOperation(f.c,'create_trip',{...input,tripId:id},'https://synthetic.invalid'),/INVALID_INPUT/);
 await assert.rejects(runOperation(f.c,'confirm',{},'https://synthetic.invalid'),/INVALID_INPUT/);
 } finally {if(old===undefined) delete process.env.AI_CONNECT_WRITES_ENABLED;else process.env.AI_CONNECT_WRITES_ENABLED=old;}
});
test('writes flag, bundle scopes and existing trip authorization fail closed before preparation',async()=>{
 const old=process.env.AI_CONNECT_WRITES_ENABLED;
 try {
  delete process.env.AI_CONNECT_WRITES_ENABLED;const f=fixture();await assert.rejects(runOperation(f.c,'create_trip',input,'https://synthetic.invalid'),/WRITE_TOOLS_DISABLED/);assert.equal(f.counts().calls,0);
  process.env.AI_CONNECT_WRITES_ENABLED='true';
  const flight={flightNumber:'ZZ100',departure:{airport:'TPE',date:'2035-01-16',time:'09:00',timezone:'Asia/Taipei'},arrival:{airport:'CJU',date:'2035-01-16',time:'12:00',timezone:'Asia/Seoul'},status:'confirmed'};
  await assert.rejects(runOperation(f.c,'create_trip',{...input,flights:[flight]},'https://synthetic.invalid'),/FORBIDDEN/);
  const all=fixture(['create_trip','add_flight','add_lodging','add_expense']);
  await assert.rejects(runOperation(all.c,'add_flight',{scope:{tripId:id,requestId:'synthetic'},flight},'https://synthetic.invalid'),/NOT_FOUND/);
  all.c.grant.trip_ids=[syntheticId(80)];const r=await runOperation(all.c,'add_flight',{scope:{tripId:syntheticId(80),requestId:'synthetic'},flight},'https://synthetic.invalid');assert.equal((r as {data:{confirmationUrl:string}}).data.confirmationUrl,`https://synthetic.invalid/trip/${syntheticId(80)}/ai-confirm/${id}`);
  await assert.rejects(runOperation(all.c,'add_expense',{},'https://synthetic.invalid'),/NOT_FOUND/);
 } finally {if(old===undefined) delete process.env.AI_CONNECT_WRITES_ENABLED;else process.env.AI_CONNECT_WRITES_ENABLED=old;}
});
test('MCP tools are filtered by granted operations, flag and Stage 1 support',async()=>{
 const old={AI_CONNECT_ENABLED:process.env.AI_CONNECT_ENABLED,AI_CONNECT_ORIGIN:process.env.AI_CONNECT_ORIGIN,AI_CONNECT_WRITES_ENABLED:process.env.AI_CONNECT_WRITES_ENABLED};
 Object.assign(process.env,{AI_CONNECT_ENABLED:'true',AI_CONNECT_ORIGIN:'https://synthetic.invalid'});
 try {for(const enabled of [false,true]) {
  process.env.AI_CONNECT_WRITES_ENABLED=String(enabled);const f=fixture(['list_trips','create_trip','add_expense']);
  const r=await mcpHandler({async resolve(){return f.c;}})(new Request('https://synthetic.invalid/api/mcp',{method:'POST',headers:{authorization:'Bearer '+'a'.repeat(43),'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list',params:{}})}));
  const body=await r.json();assert.deepEqual(body.result.tools.map((t:{name:string})=>t.name),enabled?['list_trips','create_trip','add_expense']:['list_trips']);assert.equal(f.counts().rechecks,1);
 }} finally {for(const [k,v] of Object.entries(old)) if(v===undefined) delete process.env[k];else process.env[k]=v;}
});
test('expense uses the shared proposal-only entry and exactly one final recheck',async()=>{
 const before=process.env.AI_CONNECT_WRITES_ENABLED;process.env.AI_CONNECT_WRITES_ENABLED='true';
 try {
  const f=fixture(['add_expense']);const tripId=syntheticId(80);f.c.grant.trip_ids=[tripId];
  const r=await runOperation(f.c,'add_expense',{scope:{tripId,requestId:'synthetic-expense'},expense:{name:'合成支出',amount:100,currency:'JPY',date:'2035-01-17'}},'https://synthetic.invalid');
  assert.deepEqual(r,{ok:true,data:{status:'pending',authorizationId:id,confirmationUrl:`https://synthetic.invalid/trip/${tripId}/ai-confirm/${id}`}});assert.deepEqual(f.counts(),{calls:1,rechecks:1});
 }finally {if(before===undefined) delete process.env.AI_CONNECT_WRITES_ENABLED;else process.env.AI_CONNECT_WRITES_ENABLED=before;}
});
