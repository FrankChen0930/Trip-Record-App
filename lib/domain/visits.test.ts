/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Synthetic unit/contract fixtures only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmDay, selfCorrectVisit, registerVisit, visitCounts } from './visits.ts';
import type { ActualVisit, PlannedVisit } from './visits.ts';
const date = '2027-01-15', now = '2027-01-15T14:00:00Z';
const planned: PlannedVisit[] = Array.from({ length: 7 }, (_, i) => ({ id: `item-${i}`, placeId: `place-${i}`, date, participantIds: ['甲', '乙', '丙'], cancelled: i === 6 }));
test('B04 seven stops one cancelled two skip one: batch footprints correct and repeat idempotent', () => {
  const before = structuredClone(planned);
  const adjustments = ['乙', '丙'].map(memberId => ({ plannedItemId: 'item-5', memberId, attended: false }));
  let visits = confirmDay([], planned, date, 'adjusted', '甲', now, true, adjustments);
  assert.equal(visitCounts(visits, '甲').visitCount, 6);
  assert.equal(visitCounts(visits, '乙').visitCount, 5);
  assert.equal(visitCounts(visits, '丙').visitCount, 5);
  for (const memberId of ['乙', '丙']) visits = registerVisit(visits, { id: `detour-${memberId}`, placeId: 'demo-detour', date, memberId, status: 'visited', registrarMemberId: memberId, selfCorrected: false, registeredAt: now }, true);
  assert.equal(visitCounts(visits, '乙').visitCount, 6);
  assert.equal(visitCounts(visits, '丙').visitCount, 6);
  assert.ok(visits.some(v => v.memberId === '乙' && v.placeId === 'place-5' && v.status === 'not_visited'));
  assert.deepEqual(confirmDay(visits, planned, date, 'all', '乙', '2027-01-16T00:00:00Z', true), visits);
  assert.deepEqual(planned, before);
  assert.ok(visits.filter(v => v.plannedItemId).every(v => v.registrarMemberId === '甲'));
});
test('B04 self correction survives subsequent group confirm; later creates no visits', () => {
  const visits = confirmDay([], planned, date, 'all', '甲', now, true);
  const visit = visits.find(v => v.memberId === '乙' && v.plannedItemId === 'item-1')!;
  const corrected = selfCorrectVisit(visits, visit.id, '乙', 'not_visited', now);
  assert.deepEqual(confirmDay(corrected, planned, date, 'all', '甲', now, true), corrected);
  assert.throws(() => selfCorrectVisit(visits, visit.id, '甲', 'not_visited', now));
  assert.deepEqual(confirmDay([], planned, date, 'later', '甲', now, true), []);
  assert.throws(() => confirmDay([], planned, date, 'all', '甲', now, false));
});
test('B05 no GPS, backfill same place twice counts one place two visits, review kept separate', () => {
  let rows: ActualVisit[] = [];
  const first: ActualVisit = { id: 'manual-1', placeId: 'same-place', date: '2020-01-01', memberId: '甲', status: 'visited', registrarMemberId: '甲', selfCorrected: false, registeredAt: now };
  rows = registerVisit(rows, first, true);
  rows = registerVisit(rows, { ...first, id: 'manual-2', date: '2021-01-01' }, true);
  rows = registerVisit(rows, first, true);
  assert.deepEqual(visitCounts(rows, '甲'), { distinctPlaces: 1, visitCount: 2 });
  assert.equal('rating' in rows[0], false);
  assert.throws(() => registerVisit(rows, { ...first, placeId: 'other' }, true));
});
