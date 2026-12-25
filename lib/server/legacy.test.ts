import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadLegacyTriage } from './legacy.ts';
test('legacy adapter uses controlled RPC and returns only SQL-scoped minimal projection',async()=>{
 const calls:string[]=[];
 const result=await loadLegacyTriage({rpc:async(name:string)=>{calls.push(name);return {data:{trips:[{id:'demo-trip',name:'合成旅程',privateNotes:'不可回傳'}],favorites:[{id:'demo-favorite',title:'合成收藏',secret:'不可回傳'}]},error:null};}});
 assert.deepEqual(calls,['app_legacy_triage']);assert.deepEqual(result,{trips:[{id:'demo-trip',name:'合成旅程'}],favorites:[{id:'demo-favorite',title:'合成收藏'}]});
 assert.deepEqual(await loadLegacyTriage({rpc:async()=>({data:{trips:[],favorites:[]},error:null})}),{trips:[],favorites:[]});
});
test('legacy adapter fails closed on RPC errors and malformed response; never substitutes global table reads',async()=>{
 for(const result of [{data:null,error:{message:'private detail'}},{data:{trips:[{id:'demo-trip'}],favorites:[]},error:null}]) await assert.rejects(loadLegacyTriage({rpc:async()=>result}),/LEGACY_UNAVAILABLE/);
});
