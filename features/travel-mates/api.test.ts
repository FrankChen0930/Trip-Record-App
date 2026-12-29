import test from 'node:test';
import assert from 'node:assert/strict';
import {createMatesApi} from './api.ts';
import {captureSessionOperation,resetSessionState,createIdentityBoundary,SessionChangedError} from '../auth/sessionBoundary.ts';
import type {ItemValue} from './model.ts';
const value:ItemValue={kind:'lodging',summary:{name:'合成住宿',check_in:'2035-01-16',check_out:'2035-01-20'},status:'booked',assignee:null};
test('manual and paste use identical RPC, version and original request; no organizer approval field',async()=>{
 const calls:{name:string;args:Record<string,unknown>|undefined}[]=[];
 const api=createMatesApi({rpc:async(name,args)=>{calls.push({name,args});return {data:{id:'item'},error:null};}});
 for(const origin of ['manual','paste'] as const)await api.write('trip','item',3,'same-request',origin,value,captureSessionOperation());
 assert.equal(calls.length,2);
 for(const call of calls)assert.deepEqual(call,{name:'app_mates_write',args:{p_trip:'trip',p_id:'item',p_version:3,p_request:'same-request',p_origin:call.args?.p_origin,p_value:value,p_confirm:true}});
});
test('account change cancels a preview confirmation before any RPC and rejects in-flight old identity response',async()=>{
 const boundary=createIdentityBoundary(()=>resetSessionState());boundary('SIGNED_IN','synthetic-a');
 let count=0,release:(v:{data:unknown;error:null})=>void=()=>{};
 const api=createMatesApi({rpc:()=>{count++;return new Promise(resolve=>{release=resolve;});}});
 const old=captureSessionOperation();boundary('SIGNED_IN','synthetic-b');
 await assert.rejects(api.write('trip','item',1,'old','paste',value,old),SessionChangedError);assert.equal(count,0);
 const pending=api.read('trip');await Promise.resolve();
 boundary('SIGNED_IN','synthetic-a');release({data:{me:'synthetic-b'},error:null});
 await assert.rejects(pending,SessionChangedError);
});
test('DB error details are never reflected; symbolic conflicts give actionable text',async()=>{
 const api=createMatesApi({rpc:async()=>({data:null,error:{message:'PRIVATE-CODE secret@example.test'}})});
 await assert.rejects(api.read('trip'),e=>!String(e).includes('PRIVATE-CODE') && !String(e).includes('@'));
 const conflict=createMatesApi({rpc:async()=>({data:null,error:{message:'MATES_CONFLICT'}})});
 await assert.rejects(conflict.read('trip'),/重新整理/);
});
test('forbidden reads preserve the symbolic server code and Chinese message',async()=>{
 const api=createMatesApi({rpc:async()=>({data:null,error:{code:'P0001',message:'MATES_FORBIDDEN'}})});
 await assert.rejects(api.read('trip'),error=>{
  assert.ok(error instanceof Error);
  assert.equal(error.message,'你已無此旅程的參與資格，請返回旅程列表。');
  assert.ok('code' in error);
  assert.equal(error.code,'MATES_FORBIDDEN');
  return true;
 });
});
