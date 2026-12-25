import {test} from 'node:test';import assert from 'node:assert/strict';
import {overlapWarnings,visitSummary,recordError,type Visit} from './model.ts';
test('B05 one place two visits; coordinates not required',()=>{
 assert.deepEqual(visitSummary([{place_key:'demo'},{place_key:'demo'}] as Visit[]),{places:1,visits:2});
});
test('B08 everyone participates by default; skip removes own overlap; another member can overlap',()=>{
 const items=[{id:'a',location:'合成甲',start_time:'10:00',end_time:'11:00'},{id:'b',location:'合成乙',start_time:'10:30',end_time:'12:00'}];
 assert.equal(overlapWarnings(items,[],'demo').length,1);
 assert.equal(overlapWarnings(items,[{itinerary_id:'b',member_id:'demo',subgroup:'乙組',skipped:true}],'demo').length,0);
 assert.equal(overlapWarnings(items,[{itinerary_id:'b',member_id:'other',subgroup:'乙組',skipped:true}],'demo').length,1);
 assert.deepEqual(overlapWarnings([{id:'a',location:'未定時'},{id:'b',location:'未定時'}],[],'demo'),[]);
});

test('record errors use Traditional Chinese and never expose raw database diagnostics',()=>{
 assert.match(recordError('TRIP_VERSION_CONFLICT'),/重新整理/);
 assert.match(recordError('TRIP_LIFECYCLE_LOCKED'),/重開/);
 assert.match(recordError('INVALID_TIMEZONE_OR_REASON'),/有效/);
 assert.equal(recordError('synthetic private SQL detail'),'無法儲存紀錄，請重新整理後再試。');
});
