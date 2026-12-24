/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Synthetic unit/contract fixtures only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTimelineItem, detectConflicts, includedInCost, tripDateChange } from './itinerary.ts';
const base = { id: 'demo-meeting', planId: 'demo-plan', date: '2027-01-15', start: { date: '2027-01-15', time: '10:00', timeZone: 'Asia/Seoul' }, end: { date: '2027-01-15', time: '11:00', timeZone: 'Asia/Seoul' }, category: 'meeting', constraint: 'flexible', mustSchedule: true, booked: false, backup: false, backupSelected: false } as const;
test('B08 default everyone; separate subgroups same time allowed; shared member warned', () => {
  const a = createTimelineItem(base, ['甲', '乙']);
  assert.deepEqual(a.participantIds, ['甲', '乙']);
  const b = createTimelineItem({ ...base, id: 'demo-b', participantIds: ['乙'] }, ['甲', '乙']);
  const subgroup = { ...a, participantIds: ['甲'] };
  assert.deepEqual(detectConflicts([subgroup, b]), []);
  assert.deepEqual(detectConflicts([a, b])[0].memberIds, ['乙']);
});
test('B08 fixed booked items are reported without mutation, backups excluded, plans separate', () => {
  const a = createTimelineItem({ ...base, constraint: 'fixed_time', booked: true }, ['甲']);
  const b = { ...a, id: 'demo-b', booked: false, constraint: 'flexible' } as const;
  const before = structuredClone([a, b]);
  assert.deepEqual(detectConflicts([a, b])[0].protectedItemIds, [a.id]);
  assert.deepEqual([a, b], before);
  assert.equal(includedInCost({ ...b, backup: true }), false);
  assert.deepEqual(detectConflicts([a, { ...b, backup: true }]), []);
  assert.deepEqual(detectConflicts([a, { ...b, planId: 'another' }]), []);
  assert.equal(includedInCost({ ...b, backup: true, backupSelected: true }), true);
});
test('B06 date-only no-place activities stay untimed; trip date change reports without deletion', () => {
  const item = createTimelineItem({ ...base, start: undefined, end: undefined }, ['甲']);
  assert.equal(item.placeId, undefined); assert.equal(item.start, undefined);
  assert.deepEqual(tripDateChange([item], '2027-01-16', '2027-01-20'), { outsideItemIds: [item.id] });
  assert.throws(() => createTimelineItem({ ...base, participantIds: ['丁'] }, ['甲']));
  assert.throws(() => createTimelineItem({ ...base, end: base.start }, ['甲']));
});
test('B08 touching interval boundaries are not overlaps', () => {
  const a = createTimelineItem(base, ['甲']);
  assert.deepEqual(detectConflicts([a, { ...a, id: 'b', start: a.end, end: { ...base.end, time: '12:00' } }]), []);
});
