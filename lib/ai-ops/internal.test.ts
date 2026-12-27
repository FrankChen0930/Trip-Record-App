import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InternalOperations, parsePreparation, receiptSummary, undoSummary } from './internal.ts';
import { executeAppInternal } from './internal-app.ts';
import { mockFixture, id } from '../../scripts/ai-ops/mock.ts';
import type { Receipt } from '../import/service.ts';
const input={operation:'add_candidates',scope:{tripId:id(80),requestId:'synthetic',expectedVersion:'snapshot-token'},candidates:[{clientRef:'a',name:'合成候選',category:'attraction'}],selectedRefs:['a']};
test('strict scope and selection contract; no prompt, actor, grant or confirmed authorizes',()=>{
 assert.deepEqual(parsePreparation(input),input);
 for(const key of ['confirmed','actor','actorId','channel','grant','prompt','authorizationId']) assert.throws(()=>parsePreparation({...input,[key]:true}),/INVALID_INPUT/);
 for(const patch of [{selectedRefs:['missing']},{selectedRefs:['a','a']},{candidates:[input.candidates[0],input.candidates[0]]},{scope:{...input.scope,expectedVersion:1}},{scope:{...input.scope,userId:id(1)}},{candidates:[{...input.candidates[0],hours:'verified 10:00'}]}]) assert.throws(()=>parsePreparation({...input,...patch}),/INVALID_INPUT/);
 assert.throws(()=>parsePreparation({...input,authorizationId:id(99)},false),/INVALID_INPUT/);
 assert.deepEqual(parsePreparation({...input,authorizationId:id(99)},true),input);
 assert.throws(()=>parsePreparation({operation:'create_plan_draft',active:false}),/DRAFT_IMPORT_UNSUPPORTED/);
});
test('whitelists cannot leak full receipts or unknown/private undo fields; originals are untouched',()=>{
 const receipt={batchId:id(90),requestId:'synthetic',createdIds:[id(91)],updatedIds:[],digest:'SECRET',pending:[{item:{payload:{note:'PRIVATE'}}}],actorId:id(11),sources:[{source:'PRIVATE'}]} as unknown as Receipt;
 const original=structuredClone(receipt),safe=receiptSummary(receipt);
 assert.deepEqual(safe,{batchId:id(90),receiptId:id(90),requestId:'synthetic',createdIds:[id(91)],updatedIds:[]});
 safe.createdIds.push(id(92));assert.deepEqual(receipt,original);
 const undo=undoSummary({undoableIds:[],noopIds:[],protectedRows:[{id:id(90),reasons:['placed','PRIVATE']}],fieldRestores:[{id:id(90),field:'note',value:'PRIVATE'}]});
 assert.deepEqual(undo.protectedRows[0].reasons,['placed','referenced']);assert.doesNotMatch(JSON.stringify(undo),/PRIVATE|fieldRestores/);
});
test('MCP refuses before payload parsing, including malformed input and App-local-disabled mode',async()=>{
 const f=mockFixture(),client={rpc:async()=>{throw new Error('MUST_NOT_CALL');}},s=new InternalOperations(f.context('organizer','mcp'),client);
 await assert.rejects(s.prepare(null),/MCP_GRANT_REQUIRED/);await assert.rejects(s.execute(null),/MCP_GRANT_REQUIRED/);await assert.rejects(s.listActivity(null),/MCP_GRANT_REQUIRED/);
 assert.deepEqual(await executeAppInternal(new Request('http://internal.invalid'),'execute',null,'mcp'),{ok:false,error:{code:'MCP_GRANT_REQUIRED',status:403}});
});
test('summary, uninvited and revoked contexts cannot reach data; session/client actor mismatch refuses',async()=>{
 const f=mockFixture();let calls=0;const client={rpc:async()=>{calls++;return {data:{actorMemberId:id(12),canWrite:true},error:null};}};
 for(const role of ['summary','uninvited','revoked'] as const) await assert.rejects(new InternalOperations(f.context(role),client).prepare(input),/FORBIDDEN|NOT_FOUND/);
 assert.equal(calls,0);
 await assert.rejects(new InternalOperations(f.context('organizer'),client).prepare(input),/FORBIDDEN/);assert.equal(calls,1);
 const switched={...f.context('organizer'),userId:id(4)};await assert.rejects(new InternalOperations(switched,client).prepare(input),/MEMBER_REQUIRED/);assert.equal(calls,1);
});
