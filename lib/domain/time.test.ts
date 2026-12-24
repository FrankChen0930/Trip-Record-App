/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Synthetic unit/contract fixtures only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { durationMinutes, tripDay, nights, sortTimeline, toEpoch, isLocalDate, isTimeZone } from './time.ts';
const local = (date: string, time: string, timeZone = 'Asia/Seoul') => ({ date, time, timeZone });
test('B10 Taipei 08:00 to Seoul 11:30 same day lasts 150 minutes', () => {
  assert.equal(durationMinutes(local('2027-01-15', '08:00', 'Asia/Taipei'), local('2027-01-15', '11:30')), 150);
});
test('B06 Day 1 start, previous date Day 0, prior dates negative; device independent', () => {
  assert.equal(tripDay('2027-01-15', '2027-01-15'), 1);
  assert.equal(tripDay('2027-01-15', '2027-01-14'), 0);
  assert.equal(tripDay('2027-01-15', '2027-01-13'), -1);
  assert.equal(tripDay('2027-01-31', '2027-02-01'), 2);
});
test('B11 checkin included and checkout excluded: two stays four nights', () => {
  assert.equal(nights('2027-01-15', '2027-01-17') + nights('2027-01-17', '2027-01-19'), 4);
  assert.equal(nights('2027-01-15', '2027-01-15'), 0);
  assert.throws(() => nights('2027-01-16', '2027-01-15'));
});
test('B06 timezone-safe sorting keeps untimed dates without inventing hours', () => {
  const untimed = { id: 'rest', date: '2027-01-15' };
  const items = [untimed, { id: 'tpe', date: '2027-01-15', start: local('2027-01-15', '08:00', 'Asia/Taipei') }, { id: 'icn', date: '2027-01-15', start: local('2027-01-15', '08:30') }];
  assert.deepEqual(sortTimeline(items).map(i => i.id), ['icn', 'tpe', 'rest']);
  assert.deepEqual(untimed, { id: 'rest', date: '2027-01-15' });
  assert.deepEqual(sortTimeline([{ id: 'b', date: '2027-01-17' }, untimed]).map(i => i.id), ['rest', 'b']);
});
test('B10 validates calendar, zone, impossible DST gaps and ambiguous folds', () => {
  assert.equal(isLocalDate('2027-02-29'), false);
  assert.equal(isLocalDate('2028-02-29'), true);
  assert.equal(isTimeZone('Invalid/Zone'), false);
  assert.throws(() => toEpoch(local('2027-01-15', '25:00')));
  assert.throws(() => toEpoch(local('2026-03-08', '02:30', 'America/New_York')), /Nonexistent/);
  assert.throws(() => toEpoch(local('2026-11-01', '01:30', 'America/New_York')), /ambiguous/);
  assert.throws(() => durationMinutes(local('2027-01-16', '08:00'), local('2027-01-15', '08:00')));
});
test('B06 timezone names require IANA identifiers, not fixed offset strings', () => {
  assert.equal(isTimeZone('+08:00'), false); assert.equal(isTimeZone('UTC'), true);
  assert.equal(isTimeZone('Asia/Seoul'), true);
});
