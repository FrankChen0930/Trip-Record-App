import test from 'node:test';
import assert from 'node:assert/strict';
import { mockSource } from '../../scripts/ai-gateway/source-mock.ts';
import { executeRead } from './service.ts';
test('draft pagination binds operation/member/trip and excludes active, cross-trip and removed plans',async()=>{
 const s=mockSource(),f=s.fixture;
 f.port.plansData.push({id:'40000000-0000-4000-8000-000000000103',trip_id:s.tripId,name:'第二草案'});
 const first=await s.read({operation:'list_drafts',tripId:s.tripId,limit:1});assert.equal(first.ok,true);if(!first.ok) return;
 const page=first.data as {items:{id:string;name:string}[];nextCursor:string};assert.deepEqual(page.items,[f.draft]);assert.ok(page.nextCursor);
 const next=await s.read({operation:'list_drafts',tripId:s.tripId,limit:1,cursor:page.nextCursor});assert.equal(next.ok,true);if(!next.ok) return;
 assert.deepEqual(next.data,{items:[{id:'40000000-0000-4000-8000-000000000103',name:'第二草案'}],nextCursor:null});
 const switched=await executeRead(f.context('organizer'),f.port,{operation:'list_drafts',tripId:s.tripId,cursor:page.nextCursor});assert.equal(switched.ok,false);if(!switched.ok) assert.equal(switched.error.code,'INVALID_CURSOR');
 f.port.plansData=f.port.plansData.filter(p=>p.id!==f.draft.id);
 const removed=await s.read({operation:'get_itinerary',tripId:s.tripId,day:3,draft:f.draft});assert.equal(removed.ok,false);if(!removed.ok) assert.equal(removed.error.code,'NOT_FOUND');
});
test('draft listing rechecks membership and active plan before returning',async()=>{
 const s=mockSource(),f=s.fixture,original=f.port.drafts!;
 f.port.drafts=async(...args)=>{const rows=await original(...args);f.repository.actors[1].member.status='suspended';return rows;};
 const r=await s.read({operation:'list_drafts',tripId:s.tripId});assert.equal(r.ok,false);if(!r.ok) assert.equal(r.error.code,'MEMBER_REQUIRED');
 const second=mockSource();let count=0;second.fixture.port.activePlan=async()=>++count===1?'40000000-0000-4000-8000-000000000100':'40000000-0000-4000-8000-000000000101';
 const changed=await second.read({operation:'list_drafts',tripId:second.tripId});assert.equal(changed.ok,false);if(!changed.ok) assert.equal(changed.error.code,'DATA_UNAVAILABLE');
});
