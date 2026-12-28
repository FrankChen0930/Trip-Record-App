import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePreparation, receiptSummary } from './internal.ts';
import type { Receipt } from '../import/service.ts';
const id='44000000-0000-4000-8000-000000000001';
const input={operation:'create_plan_draft',scope:{tripId:id,requestId:'draft-unit',expectedVersion:'current'},name:'合成草案',active:false,placements:[{candidateId:id,day:0,start:'10:00',end:'11:00'}]};
test('dedicated draft parser requires explicit authorized ids, day and interval; rejects identity/activation/implicit plan',()=>{
 assert.deepEqual(parsePreparation(input),input);
 for(const patch of [{actor:id},{confirmed:true},{active:true},{planId:id},{placements:[{...input.placements[0],planRef:'old'}]},{placements:[{...input.placements[0],start:'24:00'}]},{placements:[{...input.placements[0],end:'09:00'}]},{placements:[{...input.placements[0],day:0.5}]}]) assert.throws(()=>parsePreparation({...input,...patch}),/INVALID_INPUT/);
 assert.deepEqual(parsePreparation({...input,authorizationId:id},true),input);
});
test('safe draft receipt retains database draft id and hides preview/identity',()=>{
 const r={batchId:id,requestId:'draft-unit',createdIds:[id],updatedIds:[],draftId:id,preview:'PRIVATE'} as unknown as Receipt;
 assert.deepEqual(receiptSummary(r),{batchId:id,receiptId:id,requestId:'draft-unit',createdIds:[id],updatedIds:[],draftId:id});
});
