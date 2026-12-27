/** Supported-operation demo. Explicitly reports the blocked core draft step. No private output. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const candidates=names=>names.map((name,n)=>({clientRef:'c'+n,name,category:name.includes('店家待選')?'restaurant':'attraction',mapIds:{osm:'synthetic-'+randomUUID()}}));
async function input(r,requestId,names) {
 const rows=candidates(names),s=await r.session();
 return {operation:'add_candidates',scope:{tripId:r.fixture.trip,requestId,expectedVersion:await s.version(r.fixture.trip)},candidates:rows,selectedRefs:rows.map(c=>c.clientRef)};
}
async function apply(r,i) {
 const s=await r.session(),p=await s.prepare(i);
 await (await r.session()).confirm(i.scope.tripId,p.authorizationId);
 return (await r.session()).execute({...i,authorizationId:p.authorizationId});
}
async function undo(r,receipt,requestId) {
 const s=await r.session(),i={operation:'undo_action',scope:{tripId:r.fixture.trip,requestId,expectedVersion:await s.version(r.fixture.trip)},batchId:receipt.batchId,receiptId:receipt.batchId},p=await s.prepare(i);
 await (await r.session()).confirm(i.scope.tripId,p.authorizationId);
 const out=await (await r.session()).execute({...i,authorizationId:p.authorizationId});
 return {preview:p.undo,result:out.data.undo,authorizationId:p.authorizationId,input:i};
}
const count=(snapshot,trip)=>snapshot.trip_bucket_list.filter(c=>c.trip_id===trip && c.deleted_at===null).length;
function official(snapshot) {
 return {trips:snapshot.trips.map(t=>({id:t.id,active_plan_id:t.active_plan_id})),plans:snapshot.trip_plans,itinerary:snapshot.trip_itinerary,
 flights:snapshot.flight_segments,stays:snapshot.lodging_stays,refs:snapshot.travel_timeline_refs,tickets:snapshot.booking_private_details};
}
export async function writeScenario(r,{emit=console.log}={}) {
 const prefix='p4b2-'+randomUUID(),trip=r.fixture.trip;
 // The synthetic driver explicitly triggers App confirmation. Pasting/previewing alone never confirms.
 const initial=await r.snapshot(),restaurant='安國站周邊室內餐廳（店家待選）';
 const restaurants=initial.trip_bucket_list.filter(c=>c.trip_id===trip && c.title===restaurant && c.deleted_at===null);
 assert.ok(restaurants.length<=1,'ambiguous synthetic restaurant');
 if(!restaurants.length) await apply(r,await input(r,prefix+'-restaurant',[restaurant]));
 const baseline=await r.snapshot(),n=count(baseline,trip);
 const i=await input(r,prefix+'-A',['星空圖書館','首爾工藝博物館','東大門設計廣場']),s=await r.session(),p=await s.prepare(i);
 assert.equal(count(await r.snapshot(),trip),n);
 if(r.concurrent) await Promise.all([s.confirm(trip,p.authorizationId),(await r.session()).confirm(trip,p.authorizationId)]);
 else await s.confirm(trip,p.authorizationId);
 const execution={...i,authorizationId:p.authorizationId};
 const [a,replay]=r.concurrent ? await Promise.all([s.execute(execution),(await r.session()).execute(execution)]) : [await s.execute(execution),await (await r.session()).execute(execution)];
 assert.deepEqual(replay.fullReceipt,a.fullReceipt);assert.equal(count(await r.snapshot(),trip),n+3);
 const latest=await (await r.session()).version(trip);
 await assert.rejects((await r.session()).prepare({operation:'create_plan_draft',scope:{tripId:trip,requestId:prefix+'-B',expectedVersion:latest},name:'第三天｜雨天室內備案',active:false,
 placements:[['10:00','首爾工藝博物館'],['12:00','安國站周邊室內餐廳（店家待選）'],['14:00','東大門設計廣場'],['17:00','星空圖書館']].map(([start,name])=>({day:3,planRef:'new-draft',candidateRef:name,start}))}),/DRAFT_IMPORT_UNSUPPORTED/);
 const activity=await (await r.session()).listActivity({operation:'list_activity',tripId:trip,onlyOwnUndoableImportBatches:true});assert.ok(activity.items.some(b=>b.batchId===a.fullReceipt.batchId));
 const undoneA=await undo(r,a.fullReceipt,prefix+'-undo-A');assert.equal(undoneA.result.undoableIds.length,3);
 // Additional dependency-free three and mixed three demonstrate actual removal/retention.
 const free=await apply(r,await input(r,prefix+'-free',['合成無依賴一','合成無依賴二','合成無依賴三']));
 const freeUndo=await undo(r,free.fullReceipt,prefix+'-undo-free');assert.equal(freeUndo.result.undoableIds.length,3);
 const mixed=await apply(r,await input(r,prefix+'-mixed',['合成保護一','合成可撤二','合成可撤三'].map(name=>name+'-'+prefix.slice(5,13))));
 await r.protectCandidate(mixed.fullReceipt.createdIds[0]);
 const mixedUndo=await undo(r,mixed.fullReceipt,prefix+'-undo-mixed');assert.equal(mixedUndo.result.undoableIds.length,2);assert.equal(mixedUndo.result.protectedRows.length,1);assert.ok(mixedUndo.result.protectedRows[0].reasons.includes('voted'));
 const retry=await (await r.session()).execute({...mixedUndo.input,authorizationId:mixedUndo.authorizationId});assert.equal(retry.data.replayed,true);assert.deepEqual(retry.data.undo,mixedUndo.result);
 const after=await r.snapshot();assert.deepEqual(official(after),official(baseline));
 const summary={coreDemoComplete:false,confirmationTriggeredBy:'synthetic App test driver',A:a.fullReceipt.batchId,B:null,candidates:{before:n,afterA:n+3,afterResend:n+3,afterUndoA:n,final:count(after,trip)},draftStops:[],draftStatus:'DRAFT_IMPORT_UNSUPPORTED',resendFullReceiptEqual:true,concurrency:r.concurrent?'real HTTP requests':'PGlite sequential (no PG17 contention claim)',
 undoA:{removed:3,protected:0},independent:{removed:3,protected:0},mixed:{removed:2,protected:1,reasons:mixedUndo.result.protectedRows[0].reasons},officialPlanDiff:0};
 emit(JSON.stringify(summary));return summary;
}
