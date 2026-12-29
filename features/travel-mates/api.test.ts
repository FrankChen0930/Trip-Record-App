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
 await assert.rejects(conflict.read('trip'),/重新預覽/);
});
test('forbidden reads preserve the symbolic server code and Chinese message',async()=>{
 const api=createMatesApi({rpc:async()=>({data:null,error:{code:'P0001',message:'MATES_FORBIDDEN'}})});
 await assert.rejects(api.read('trip'),error=>{
  assert.ok(error instanceof Error);
  assert.equal(error.message,'你已無此旅程的參與資格，請返回旅程列表。（MATES_FORBIDDEN）');
  assert.ok('code' in error);
  assert.equal(error.code,'MATES_FORBIDDEN');
  return true;
 });
});

test('tidy sends only server token, never mutable UI row objects',async()=>{
 const calls:{name:string;args?:Record<string,unknown>}[]=[];
 const preview={rows:[],token:'a'.repeat(64)};
 const api=createMatesApi({rpc:async(name,args)=>{calls.push({name,args});return {data:name.endsWith('_v2')?preview:{item_ids:[]},error:null};}});
 const op=captureSessionOperation();const p=await api.tidyPreview('trip',op);
 await api.tidy('trip',p,'req',op);
 assert.deepEqual(calls,[{name:'app_mates_tidy_preview_v2',args:{p_trip:'trip'}},{name:'app_mates_tidy',args:{p_trip:'trip',p_preview:{token:preview.token},p_request:'req'}}]);
});
test('SQL failure causes show only de-identified code and actionable cause',async()=>{
 for(const [code,text] of [['42501','權限不足'],['57014','逾時'],['55P03','逾時'],['40P01','重新預覽'],['23503','完整性'],['P0001','無法完成'],['PGRST202','版本尚未更新'],['PGRST301','登入已失效']]){
  const api=createMatesApi({rpc:async()=>({data:null,error:{code,message:'PRIVATE secret@example.test https://example.test/?token=SECRET'}})});
  await assert.rejects(api.read('trip'),e=>{assert.match(String(e),new RegExp(text));assert.match(String(e),new RegExp(code));assert.doesNotMatch(String(e),/PRIVATE|SECRET|@|https/);return true;});
 }
});
