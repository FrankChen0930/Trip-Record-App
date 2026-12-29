import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingSharedItem, historyGroups, walletBookingVisible } from './booking-links.ts';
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

test('ticket folding cannot lose a same-ID booking of another type or another trip',()=>{
 const data={flights:[{id:'flight',trip_id:'trip-a'},{id:'other-trip',trip_id:'trip-b'}],stays:[{id:'stay',trip_id:'trip-a'}]};
 const ref={trip_id:'trip-a',ref_type:'flight_segment',ref_id:'flight'};
 assert.equal(walletBookingVisible(ref,'trip-a',data),true);
 assert.equal(walletBookingVisible({...ref,ref_id:'stay'},'trip-a',data),false);
 assert.equal(walletBookingVisible({...ref,ref_type:'lodging_stay',ref_id:'stay'},'trip-a',data),true);
 assert.equal(walletBookingVisible({...ref,ref_id:'other-trip'},'trip-a',data),false);
 assert.equal(walletBookingVisible({...ref,trip_id:'trip-b'},'trip-a',data),false);
 assert.equal(walletBookingVisible({...ref,ref_type:'transport_segment'},'trip-a',data),false);
 assert.equal(walletBookingVisible({...ref,ref_id:null},'trip-a',data),false);
});
