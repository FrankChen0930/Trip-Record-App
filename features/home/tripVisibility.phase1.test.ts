import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterHomeTrips, mergeTripSummaries } from './tripVisibility.ts';
import type { Trip } from '../../lib/types.ts';
const trip: Trip = { id: 'demo-trip', name: '合成旅程', group_id: 'demo-other-group', start_date: '2027-01-16', end_date: null, cover_url: null };
test('Phase 1 trusts caller-scoped participant rows instead of old same-group filtering', () => {
  for (const myGroupIds of [['demo-other-group'], ['demo-group'], []]) {
    const viewer = { myId: 'demo-member', isAdmin: false, myGroupIds };
    assert.deepEqual(filterHomeTrips([trip], viewer, null, true), [trip]);
  }
  assert.deepEqual(filterHomeTrips([trip], { myId: null, isAdmin: true, myGroupIds: [] }, null, true), []);
  assert.deepEqual(filterHomeTrips([trip], { myId: 'demo-member', isAdmin: false, myGroupIds: [] }, null, false), []);
});
test('summary merge is an allowlist: no accidental raw rows, spectator group or private metadata', () => {
  const summary = { id: 'demo-summary', name: '合成摘要', start_date: '2027-01-15', end_date: null, cover_url: null };
  const merged = mergeTripSummaries([trip], [summary]);
  assert.deepEqual(merged, [{ ...summary, group_id: null, shared_preview: true }]);
  assert.deepEqual(mergeTripSummaries([trip], [{ ...summary, id: trip.id }]), [trip]);
});
