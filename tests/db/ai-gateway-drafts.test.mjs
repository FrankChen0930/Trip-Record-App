import test from 'node:test';
import assert from 'node:assert/strict';
import { pgliteFixture } from '../../scripts/ai-ops/pglite.mjs';
import { sessionRead } from '../../scripts/ai-ops/session.ts';
test('list_drafts uses caller RLS, excludes active/cross-trip/deleted, and feeds get_itinerary',async()=>{
 const f=await pgliteFixture();
 try {
  const read=(role,input)=>sessionRead(f.client(role),`offline-${f.fixture.actors[['organizer','member','summary','uninvited','revoked'].indexOf(role)].user}`,input);
  const before=await f.snapshot(),tripId=f.fixture.trip;
  for(const role of ['organizer','member']) {
   const result=await read(role,{operation:'list_drafts',tripId});assert.deepEqual(result,{ok:true,data:{items:[{id:f.fixture.draft,name:'雨天草案'}],nextCursor:null}});
   const itinerary=await read(role,{operation:'get_itinerary',tripId,day:2,draft:result.data.items[0]});assert.equal(itinerary.ok,true);assert.equal(itinerary.data.plan.id,f.fixture.draft);
  }
  for(const [role,code] of [['summary','FORBIDDEN'],['uninvited','NOT_FOUND'],['revoked','NOT_FOUND']]) assert.equal((await read(role,{operation:'list_drafts',tripId})).error.code,code);
  const summary=await read('summary',{operation:'list_trips'});assert.equal(summary.data.items[0].timezone,null);
  assert.deepEqual(await f.snapshot(),before);
  await f.db.query('delete from trip_itinerary where plan_id=$1',[f.fixture.draft]);
  await f.db.query('delete from trip_plans where id=$1',[f.fixture.draft]);
  assert.deepEqual((await read('member',{operation:'list_drafts',tripId})).data,{items:[],nextCursor:null});
 } finally {await f.db.close();}
});
