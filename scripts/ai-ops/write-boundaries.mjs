/** Same synthetic session boundary checks for a coordinator-run real p. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
export async function verifyWriteBoundaries(r) {
 const trip=r.fixture.trip,s=await r.session(),before=await r.snapshot();
 const i={operation:'add_candidates',scope:{tripId:trip,requestId:'p4b2-boundary-'+randomUUID(),expectedVersion:await s.version(trip)},candidates:[{clientRef:'one',name:'合成邊界測試-'+randomUUID(),category:'attraction'}],selectedRefs:[]};
 for(const role of ['summary','uninvited','revoked']) await assert.rejects((await r.session(role)).prepare(i),role==='summary'?/FORBIDDEN/:/NOT_FOUND/);
 await assert.rejects((await r.session('organizer','mcp')).prepare(null),/MCP_GRANT_REQUIRED/);
 const p=await s.prepare(i);
 await assert.rejects(s.execute({...i,authorizationId:p.authorizationId}),/CONFIRMATION_REQUIRED/);
 await assert.rejects((await r.session('member')).confirm(trip,p.authorizationId),/CONFIRMATION_REQUIRED/);
 await s.confirm(trip,p.authorizationId);
 await assert.rejects(s.execute({...i,selectedRefs:['one'],authorizationId:p.authorizationId}),/CONFIRMATION_SCOPE_CHANGED/);
 await assert.rejects(s.execute({...i,scope:{...i.scope,tripId:r.fixture.secondTrip},authorizationId:p.authorizationId}),/FORBIDDEN|NOT_FOUND|CONFIRMATION_REQUIRED/);
 await r.expireConfirmation(p.authorizationId);
 await assert.rejects(s.execute({...i,authorizationId:p.authorizationId}),/RECONFIRM_REQUIRED/);
 const fresh=await s.prepare(i);assert.notEqual(fresh.authorizationId,p.authorizationId);
 await assert.rejects(s.confirm(trip,p.authorizationId),/RECONFIRM_REQUIRED/);
 await s.confirm(trip,fresh.authorizationId);
 const zero=await s.execute({...i,authorizationId:fresh.authorizationId});assert.equal(zero.fullReceipt.createdIds.length,0);
 const replay=await (await r.session()).execute({...i,authorizationId:fresh.authorizationId});assert.deepEqual(replay.fullReceipt,zero.fullReceipt);assert.equal(replay.data.replayed,true);
 const member=await r.session('member'),mi={...i,scope:{...i.scope,requestId:'p4b2-member-'+randomUUID(),expectedVersion:await member.version(trip)}};
 const mp=await member.prepare(mi);await member.confirm(trip,mp.authorizationId);
 await r.setMemberStatus('suspended');
 try {await assert.rejects((async()=>(await r.session('member')).execute({...mi,authorizationId:mp.authorizationId}))(),/MEMBER_REQUIRED/);}
 finally {await r.setMemberStatus('active');}
 const after=await r.snapshot();assert.deepEqual(after.trip_bucket_list,before.trip_bucket_list);assert.deepEqual(after.trip_itinerary,before.trip_itinerary);
 console.log('PASS P4B2_WRITE_BOUNDARIES roles=MCP,summary,uninvited,revoked,account-switch,cross-trip expiry=checked zero-selection=checked replay=exact');
}
