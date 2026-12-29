import test from 'node:test';
import assert from 'node:assert/strict';
import {installMatesTools,type ModelContext} from './webmcp.ts';
import {createIdentityBoundary,resetSessionState} from '../auth/sessionBoundary.ts';
const trip='44000000-0000-4000-8000-000000000080',id='44000000-0000-4000-8000-000000000090';
type Tool=Parameters<NonNullable<ModelContext['registerTool']>>[0];
function fixture() {
 const boundary=createIdentityBoundary(resetSessionState);boundary('SIGNED_IN','synthetic-a');
 const tools=new Map<string,Tool>(),removed:string[]=[],calls:unknown[]=[];
 const nav={modelContext:{registerTool(t:Tool){tools.set(t.name,t);},unregisterTool(name:string){tools.delete(name);removed.push(name);}}};
 const api={async shared(){calls.push('read');return {participants:[],items:[{id,summary:{name:'合成住宿'},assignee:null}]};},async propose(...args:unknown[]){calls.push(args);return {id,status:'pending'};}};
 const cleanup=installMatesTools(nav,trip,api,'https://app.example.test');
 return {boundary,tools,removed,calls,cleanup,api};
}
test('WebMCP absent/throwing APIs are guarded and do not affect forms',()=>{
 const api={shared:async()=>({}),propose:async()=>({id,status:'pending'})};
 installMatesTools({},trip,api,'https://app.example.test')();
 installMatesTools({get modelContext(){throw new Error('unsupported');}},trip,api,'https://app.example.test')();
 installMatesTools({modelContext:{registerTool(){throw new Error('denied');},unregisterTool(){throw new Error('denied');}}},trip,api,'https://app.example.test')();
});
test('WebMCP reads only this trip and proposes existing item; no confirm/write tool',async()=>{
 const f=fixture();
 try {
  assert.deepEqual([...f.tools.keys()],['get_shared_summary','list_assignments','propose_shared_update']);
  const summary=await f.tools.get('get_shared_summary')!.execute({});assert.ok(summary);
  const assignments=await f.tools.get('list_assignments')!.execute({});assert.deepEqual(assignments,{participants:[],items:[{id,name:'合成住宿',assignee:null}]});
  const tool=f.tools.get('propose_shared_update')!;
  const input={itemId:id,expectedVersion:2,requestId:id,patch:{status:'booked'}};
  assert.deepEqual(await tool.execute(input),{status:'pending',proposalId:id,confirmationUrl:`https://app.example.test/trip/${trip}/shared-proposals/${id}`});
  await tool.execute(input); // Same client request is forwarded, server owns replay.
  assert.equal(f.calls.length,4);
  for(const patch of [{notes:'secret'},{summary:{booking_code:'secret'}},{kind:'lodging'}])await assert.rejects(tool.execute({...input,patch}));
  await assert.rejects(tool.execute({...input,tripId:id}));
 } finally {f.cleanup();}
});
test('account switch, trip navigation and unmount unregister tools and invalidate retained callbacks',async()=>{
 const f=fixture(),old=f.tools.get('propose_shared_update')!;
 f.boundary('SIGNED_IN','synthetic-b');
 assert.equal(f.tools.size,0);assert.equal(f.removed.length,3);
 await assert.rejects(old.execute({itemId:id,expectedVersion:1,requestId:id,patch:{status:'booked'}}),/SESSION_CHANGED/);
 assert.equal(f.calls.length,0);f.cleanup();assert.equal(f.removed.length,3);
 const next=fixture(),saved=next.tools.get('get_shared_summary')!;
 next.cleanup();await assert.rejects(saved.execute({}),/SESSION_CHANGED/);assert.equal(next.tools.size,0);
});
test('provideContext fallback is cleared; in-flight old identity results cannot expose proposal links',async()=>{
 const boundary=createIdentityBoundary(resetSessionState);boundary('SIGNED_IN','synthetic-a');
 let tools:Tool[]=[],cleared=0,release:()=>void=()=>{};
 const api={shared:async()=>({}),propose:async()=>{await new Promise<void>(r=>{release=r;});return {id,status:'pending'};}};
 const cleanup=installMatesTools({modelContext:{provideContext(c){tools=c.tools;},clearContext(){tools=[];cleared++;}}},trip,api,'https://app.example.test');
 const pending=tools[2].execute({itemId:id,expectedVersion:1,requestId:id,patch:{status:'booked'}});
 boundary('SIGNED_IN','synthetic-b');release();
 await assert.rejects(pending,/SESSION_CHANGED/);assert.equal(cleared,1);assert.equal(tools.length,0);cleanup();
});
test('current window.toolManager shape gets natural-language schemas and abort cleanup',async()=>{
 const boundary=createIdentityBoundary(resetSessionState);boundary('SIGNED_IN','synthetic-a');
 let signal:AbortSignal|undefined;
 const tools:Tool[]=[];
 const cleanup=installMatesTools({toolManager:{async registerTool(t,options){tools.push(t);signal=options?.signal;}}},trip,{shared:async()=>({items:[]}),propose:async()=>({id,status:'pending'})},'https://app.example.test');
 assert.equal(tools.length,3);assert.ok(tools[0].naturalLanguageProperties?.inputSchema);
 cleanup();assert.equal(signal?.aborted,true);await assert.rejects(tools[0].execute({}),/SESSION_CHANGED/);
});
