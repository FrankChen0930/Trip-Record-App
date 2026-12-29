import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingSharedItem, historyGroups } from './booking-links.ts';
import type { SharedItem, History } from './model.ts';
const item=(patch:Partial<SharedItem>):SharedItem=>({id:'shared-a',trip_id:'trip-a',kind:'flight',source_id:'source-a',version:4,status:'booked',assignee:'mate',summary:{name:'同名訂位'},...patch});
test('booking merge requires trip, kind and source; same names and standalone items stay independent',()=>{
 const exact=item({});
 const items=[item({trip_id:'trip-b'}),item({kind:'lodging'}),item({source_id:'other'}),item({source_id:null}),exact];
 assert.equal(bookingSharedItem(items,'trip-a','flight','source-a'),exact);
 assert.equal(bookingSharedItem(items,'trip-a','flight','missing'),undefined);
 assert.equal(exact.version,4);assert.equal(exact.assignee,'mate');
});
test('activity groups transaction changes without dropping undo identities or merging actors',()=>{
 const a={id:'event-a',actor:'mate',origin:'share',confirmed_at:'2035-01-10T01:02:03.123Z'} as History;
 const b={...a,id:'event-b'},other={...a,id:'event-c',actor:'other'};
 assert.deepEqual(historyGroups([a,b,a,other]),[[a,b],[other]]);
});
