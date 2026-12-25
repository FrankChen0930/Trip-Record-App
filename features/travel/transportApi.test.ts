import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
function api(enabled=true,error:unknown=null){
 const calls:unknown[]=[];
 const run=async<T>(fn:()=>Promise<T>)=>fn();
 const exports={} as {saveTransport:(trip:string,initial:unknown,input:unknown,operation?:unknown)=>Promise<unknown>};
 const code=ts.transpileModule(readFileSync('features/travel/transportApi.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','exports',code)((name:string)=>{
 if(name==='@/features/auth/sessionBoundary')return {captureSessionOperation:()=>({run})};
 if(name==='@/lib/featureFlags')return {DETAILED_TRANSPORT:enabled};
 if(name==='./api')return {conflictMessage:'資料已被他人更新，請重新整理'};
 if(name==='@/lib/supabase/client')return {supabase:{rpc:async(...args:unknown[])=>{calls.push(args);return {data:{id:'route',version:2},error};}}};
 throw new Error(`Unexpected dependency ${name}`);
 },exports);
 return {save:exports.saveTransport,calls};
}
test('B12 API is default-off and sends one versioned RPC per complete route',async()=>{
 const off=api(false);await assert.rejects(off.save('trip',undefined,{mode:'walk'}),/尚未啟用/);assert.equal(off.calls.length,0);
 const on=api();const input={mode:'metro',detailed:false,legs:[]};
 assert.deepEqual(await on.save('trip',{id:'route',version:1},input),{id:'route',version:2});
 assert.deepEqual(on.calls,[['app_save_transport',{p_trip:'trip',p_id:'route',p_version:1,p_input:input}]]);
});
test('B12 API maps stale CAS and never starts a write after session invalidation',async()=>{
 const stale=api(true,{code:'40001',message:'TRANSPORT_VERSION_CONFLICT'});await assert.rejects(stale.save('trip',undefined,{}),/資料已被他人更新/);
 const on=api();await assert.rejects(on.save('trip',undefined,{}, {run:()=>{throw new Error('SESSION_CHANGED');}}),/SESSION_CHANGED/);assert.equal(on.calls.length,0);
});
