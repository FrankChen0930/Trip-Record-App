import { test } from 'node:test';
import assert from 'node:assert/strict';
import { storageMediaPath } from './storageMedia.ts';
test('Storage paths support legacy public/signed URLs, queries, encoded paths and bare paths',()=>{
  const base='https://synthetic.supabase.test';
  for(const bucket of ['trip-covers','trip-photos'] as const) {
    for(const value of ['covers/trip/uuid.jpg',`${bucket}/covers/trip/uuid.jpg`,`${base}/storage/v1/object/public/${bucket}/covers/trip/uuid.jpg`,`${base}/storage/v1/object/sign/${bucket}/covers/trip/uuid.jpg?token=synthetic`])
      assert.equal(storageMediaPath(value,bucket,base),'covers/trip/uuid.jpg');
    assert.equal(storageMediaPath(`${base}/storage/v1/object/public/${bucket}/a%20b.jpg`,bucket,base),'a b.jpg');
    for(const external of ['https://external.test/a.jpg',`${base}/not-storage/a.jpg`,'../bad','']) assert.equal(storageMediaPath(external,bucket,base),null);
  }
});
