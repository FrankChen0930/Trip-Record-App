import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareBookingStarts, type BookingStart } from './booking-order.ts';

const flight = (id: string, time?: string, zone?: string, name = id): BookingStart => ({ id, kind: 'flight', summary: { name, dep_local: time, dep_tz: zone } });
const stay = (id: string, date?: string, name = id): BookingStart => ({ id, kind: 'lodging', summary: { name, check_in: date } });
const order = (items: BookingStart[]) => [...items].sort(compareBookingStarts).map(i => i.id);

test('mixed flights and lodging sort by start, date-only check-in at end of day, without mutation', () => {
  const items = [flight('return', '2035-01-20T17:00', 'Asia/Seoul'), stay('hotel', '2035-01-16'), flight('outbound', '2035-01-16T09:00', 'Asia/Taipei')];
  assert.deepEqual(order(items), ['outbound', 'hotel', 'return']);
  assert.deepEqual(items.map(i => i.id), ['return', 'hotel', 'outbound']);
});

test('missing starts go last with stable kind, title and id ties', () => {
  assert.deepEqual(order([stay('missing-stay'), flight('missing-flight'), flight('timed', '2035-01-20T00:00')]), ['timed', 'missing-flight', 'missing-stay']);
  const items = [stay('s', '2035-01-16', 'A'), flight('b', '2035-01-16T00:00', undefined, 'A'), flight('z', '2035-01-16T00:00', undefined, 'Z'), flight('a', '2035-01-16T00:00:00', undefined, 'A')];
  assert.deepEqual(order(items), ['a', 'b', 'z', 's']);
  assert.equal(compareBookingStarts(items[0], items[0]), 0);
});

test('zoned departures compare absolute instants across the international date line', () => {
  assert.deepEqual(order([flight('honolulu', '2035-01-15T23:00', 'Pacific/Honolulu'), flight('kiritimati', '2035-01-16T09:00', 'Pacific/Kiritimati')]), ['kiritimati', 'honolulu']);
  assert.deepEqual(order([flight('utc', '2035-01-15T19:00', 'UTC', 'B'), flight('island', '2035-01-16T09:00', 'Pacific/Kiritimati', 'A')]), ['island', 'utc']);
});

test('unzoned times use lexical local order independently of the device timezone', () => {
  assert.deepEqual(order([flight('late', '2035-01-17 01:00'), flight('early', '2035-01-16T23:00'), stay('date', '2035-01-16')]), ['early', 'date', 'late']);
  assert.deepEqual(order([flight('bad-zone', '2035-01-16T23:00', 'Invalid/Zone'), flight('early', '2035-01-16T01:00')]), ['early', 'bad-zone']);
});

test('same-day outbound flights precede date-only lodging, which precedes later-day flights', () => {
  assert.deepEqual(order([flight('later', '2035-01-17T09:00', 'Asia/Taipei'), stay('hotel', '2035-01-16'), flight('outbound', '2035-01-16T09:00', 'Asia/Taipei'), flight('evening', '2035-01-16T23:59:59')]), ['outbound', 'evening', 'hotel', 'later']);
});

test('timed lodging retains its actual 15:00 check-in after a 09:00 flight', () => {
  assert.deepEqual(order([flight('evening', '2035-01-16T18:00'), stay('hotel', '2035-01-16 15:00'), flight('morning', '2035-01-16T09:00')]), ['morning', 'hotel', 'evening']);
});

test('mixed date-only, timed, zoned and missing starts remain transitive', () => {
  const items = [stay('date', '2035-01-16'), stay('timed', '2035-01-16T15:00'), flight('zoned', '2035-01-16T09:00', 'Asia/Taipei'), flight('local', '2035-01-17T01:00'), flight('missing')];
  for (const a of items) for (const b of items) for (const c of items) {
    if (compareBookingStarts(a, b) <= 0 && compareBookingStarts(b, c) <= 0) assert.ok(compareBookingStarts(a, c) <= 0);
  }
});
