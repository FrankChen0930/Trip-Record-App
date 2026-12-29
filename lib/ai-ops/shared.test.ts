import test from 'node:test';
import assert from 'node:assert/strict';
import {SharedOperations,parseSharedInput,sharedUpdateSchema} from './shared.ts';
import type {SupabaseClient} from '@supabase/supabase-js';
const id='44000000-0000-4000-8000-000000000080';
test('shared service accepts narrow patches; rejects identity, create, private, unknown and malformed input',()=>{
 const good={tripId:id,itemId:id,expectedVersion:2,requestId:id,patch:{summary:{description:'合成公開介紹'},status:'booked',assignee:null}};
 assert.deepEqual(parseSharedInput(good,true),good);
 for(const bad of [{...good,actor:id},{...good,itemId:null},{...good,expectedVersion:0},{...good,patch:{}},{...good,patch:{summary:{notes:'private'}}},{...good,patch:{summary:{constructor:'secret'}}},{...good,patch:{status:'paid'}},{...good,patch:{kind:'lodging'}},{...good,patch:{summary:{name:4}}}])assert.throws(()=>parseSharedInput(bad,true));
 assert.throws(()=>parseSharedInput({tripId:id,private:true},false));
 assert.equal(sharedUpdateSchema.additionalProperties,false);
});
test('shared service forwards only stored proposal preparation and caller grant; no confirm method',async()=>{
 const calls:{name:string;args:unknown}[]=[];
 const service=new SharedOperations({rpc:async(name:string,args:unknown)=>{calls.push({name,args});return {data:name==='ai_connect_proposals_supported'?['propose_shared_update']:{id,status:'pending'},error:null};}} as unknown as SupabaseClient,id);
 const input={tripId:id,itemId:id,expectedVersion:3,requestId:id,patch:{status:'booked'}};
 assert.equal((await service.propose(input)).status,'pending');
 assert.deepEqual(calls[1],{name:'app_mates_propose',args:{p_trip:id,p_id:id,p_version:3,p_request:id,p_patch:input.patch,p_grant:id}});
 assert.equal('confirm' in service,false);
});
