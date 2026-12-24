/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { context, sharedTrip } from './fixtures.ts';
import { completionWarnings, computeLifecycle, lifecycleAllows, reopenTrip } from './lifecycle.ts';
import { canChangeVisibility, canEditItinerary, canEditJournal, canEditSharedExpenses, canManageParticipants, canUploadPhoto } from './policy.ts';
test('A10 lifecycle uses local first/last destination dates at exact boundaries', () => {
  const trip = { ...sharedTrip, startTimezone: 'Asia/Tokyo', endTimezone: 'America/Los_Angeles', startLocalDate: '2027-01-15', endLocalDate: '2027-01-20' };
  for (const [now, expected] of [['2027-01-14T14:59:59Z', 'planning'], ['2027-01-14T15:00:00Z', 'traveling'], ['2027-01-21T07:59:59Z', 'traveling'], ['2027-01-21T08:00:00Z', 'wrap_up']]) assert.equal(computeLifecycle(trip, now), expected);
  assert.equal(computeLifecycle({ ...trip, endTimezone: 'America/New_York', startLocalDate: '2027-03-13', endLocalDate: '2027-03-14' }, '2027-03-15T04:00:00Z'), 'wrap_up');
});
test('A10 completed locks itinerary/places/expenses, permits photos/journals; archived shared content read-only', () => {
  const c = context('甲');
  for (const manualLifecycle of ['completed', 'archived'] as const) {
    const closed = { ...c, trip: { ...sharedTrip, manualLifecycle } };
    assert.equal(canEditItinerary(closed).allow, false); assert.equal(canEditSharedExpenses(closed, c.member!.id).allow, false);
    assert.equal(canUploadPhoto(closed).allow, manualLifecycle === 'completed'); assert.equal(canEditJournal(closed).allow, manualLifecycle === 'completed');
    assert.ok(canChangeVisibility(closed).allow); assert.ok(canManageParticipants(closed).allow);
    assert.equal(computeLifecycle(closed.trip, '2027-01-01T00:00:00Z'), manualLifecycle);
    assert.equal(computeLifecycle(closed.trip, '2028-01-01T00:00:00Z'), manualLifecycle);
  }
  assert.equal(lifecycleAllows({ ...sharedTrip, manualLifecycle: 'wrap_up' }, c.now, 'ai_add'), false);
});
test('A10 reopen records reason and incremented version and survives daily recompute', () => {
  const c = { ...context('甲'), trip: { ...sharedTrip, manualLifecycle: 'archived' as const } };
  assert.equal(reopenTrip(c, '', 1).ok, false); assert.equal(reopenTrip(c, '示範修正', 0).ok, false);
  assert.equal(reopenTrip({ ...c, member: context('乙').member, account: context('乙').account }, '示範修正', 1).ok, false);
  assert.equal(reopenTrip({ ...c, channel: 'mcp' }, '示範修正', 1).ok, false);
  const result = reopenTrip(c, '示範修正', 1); assert.ok(result.ok);
  assert.equal(result.trip.version, 2); assert.equal(result.trip.reopenRecords[0].reason, '示範修正');
  assert.equal(computeLifecycle(result.trip, '2028-01-01T00:00:00Z'), 'wrap_up');
  assert.equal(computeLifecycle(result.trip, '2026-01-01T00:00:00Z'), 'wrap_up');
  assert.equal(reopenTrip(context('甲'), '示範', 1).ok, false);
});
test('A10 completion checklist returns warnings without silently marking unresolved items done', () => {
  assert.deepEqual(completionWarnings({ unsettledExpenses: true, unconfirmedVisits: true, pendingUploads: true }), ['unsettledExpenses', 'unconfirmedVisits', 'pendingUploads']);
  assert.deepEqual(completionWarnings({ unsettledExpenses: false, unconfirmedVisits: false, pendingUploads: false }), []);
});

test('R2-M3 reopen uses shared verified identity and organizer authorization', () => {
  const c = { ...context('甲'), trip: { ...sharedTrip, manualLifecycle: 'archived' as const } };
  assert.equal(reopenTrip({ ...c, account: { ...c.account!, emailVerified: false } }, 'Demo', 1).ok, false);
  assert.equal(reopenTrip({ ...c, account: { ...c.account!, suspended: true } }, 'Demo', 1).ok, false);
});
test('R2-own-expense participants and organizer can edit only their own expense', () => {
  assert.equal(canEditSharedExpenses(context('乙'), context('甲').member!.id).allow, false);
  assert.equal(canEditSharedExpenses(context('甲'), context('乙').member!.id).allow, false);
  assert.equal(canEditSharedExpenses(context('乙'), context('乙').member!.id).allow, true);
  assert.equal(canEditSharedExpenses(context('丙'), context('丙').member!.id).allow, false);
});
