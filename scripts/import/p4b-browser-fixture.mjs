/** Disposable p browser preconditions. Authenticated service writes, outside timers. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { root, run, sql } from '../local/common.mjs';
import { dataSnapshot } from './real-fixture.mjs';

export function conditionReply(batch) {
  assert.ok(Number.isInteger(batch) && batch >= 0 && batch < 5);
  return JSON.stringify({ candidates: Array.from({ length: 3 }, (_, i) => ({
    name: `合成前置批次 ${batch + 1} 候選 ${i + 1}`, category: 'attraction', city: '合成城市', status: 'unconfirmed',
  })) });
}
export function dataVolume(s, trip) {
  assert.match(trip, /^[0-9a-f-]{36}$/);
  const snapshot = dataSnapshot(s, trip);
  return { ...Object.fromEntries(['candidates', 'votes', 'memos', 'plans', 'itinerary'].map(k => [k, snapshot[k].length])),
    ...JSON.parse(sql(s.DB_URL, `select jsonb_build_object(
      'batches',(select count(*) from app_import.batches where trip='${trip}'),
      'changes',(select count(*) from app_import.changes c join app_import.batches b on b.id=c.batch where b.trip='${trip}'),
      'previews',(select count(*) from app_import.previews where trip='${trip}'));`, { readonly: true })) };
}
async function importThree(_s, f, batch) {
  // Keep TS services outside Playwright's CJS transform. JWT travels only over
  // stdin to a local child; never argv, environment, evidence or console.
  const output = run(process.execPath, ['--experimental-strip-types', join(root, 'scripts/import/p4b-condition-service.mjs')], {
    input: JSON.stringify({ trip: f.trip, batch, actor: { member: f.owner.member, session: { access_token: f.owner.session.access_token } } }),
  });
  const result = JSON.parse(output);
  if (result.ok !== true) throw Object.assign(new Error(result.error_message || 'LOCAL_PERF_PRECONDITION_FAILED'), { code: result.error_code });
}
export async function conditionTrip(s, f, count, record, deps = {}) {
  assert.ok(count === 0 || count === 5);
  const volume = deps.dataVolume ?? dataVolume, apply = deps.importThree ?? importThree;
  for (let batch = 0; batch < count; batch++) {
    const before = volume(s, f.trip);
    await apply(s, f, batch);
    const after = volume(s, f.trip);
    assert.equal(after.candidates, before.candidates + 3);
    assert.equal(after.batches, before.batches + 1);
    assert.equal(after.changes, before.changes + 3);
    record({ batch: batch + 1, outcome: 'success', before, after });
  }
}
