import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixedItineraryZone, initialItineraryDay, itineraryTodayDay, todayStatus, todayTransportLabel } from './today-status.ts';
import { localDate, todayWallet } from './selection.ts';
import type { Wallet } from './types.ts';

const stops = [
  { id: 'a', day: 1, start_time: '09:00:00', end_time: '10:00:00', item_type: 'activity' as const },
  { id: 'b', day: 1, start_time: '14:00', end_time: '15:00', item_type: 'activity' as const },
  { id: 'c', day: 3, start_time: '08:00', end_time: null, item_type: 'activity' as const },
];
const status = (time: string, items = stops) => todayStatus(items, '2026-12-26', 'Asia/Seoul', new Date(time));
test('Taipei trip days and Seoul ticket days stay independent through 23:00–01:00', () => {
  const items = [
    { id: 'day-one', day: 1, start_time: null, end_time: null, item_type: 'activity' as const },
    { id: 'day-two', day: 2, start_time: null, end_time: null, item_type: 'activity' as const },
  ];
  const tickets = ['Asia/Taipei', 'Asia/Seoul'].flatMap(tz => ['2026-12-26', '2026-12-27'].map(date => ({
    id: `${tz}/${date}`, use_local: `${date}T14:00`, tz, reservation_status: 'reserved', ticket_status: 'received',
  } as Wallet)));
  const holders = tickets.map(w => ({ wallet_item_id: w.id, member_id: 'synthetic-member' }));
  for (const [time, taipeiDate, seoulDate] of [
    ['2026-12-26T14:30Z', '2026-12-26', '2026-12-26'],
    ['2026-12-26T15:30Z', '2026-12-26', '2026-12-27'],
    ['2026-12-26T16:30Z', '2026-12-27', '2026-12-27'],
    ['2026-12-26T17:30Z', '2026-12-27', '2026-12-27'],
  ]) {
    const now = new Date(time);
    const zone = fixedItineraryZone('Asia/Taipei', now);
    const status = todayStatus(items, '2026-12-26', zone, now);
    assert.equal(status.date, taipeiDate);
    assert.equal(status.item?.id, taipeiDate === '2026-12-26' ? 'day-one' : 'day-two');
    assert.equal(localDate(now, 'Asia/Seoul'), seoulDate);
    assert.deepEqual(todayWallet(tickets, holders, 'synthetic-member', now).map(w => w.id).sort(),
      [`Asia/Taipei/${taipeiDate}`, `Asia/Seoul/${seoulDate}`].sort());
    // K02's explicitly zoned ticket must be today in the fixture's zone.
    const own = tickets.find(w => w.id === `Asia/Taipei/${localDate(now, zone)}`)!;
    assert.deepEqual(todayWallet([own], holders, 'synthetic-member', now), [own]);
  }
});
test('before first stop and between stops selects next, accepting seconds', () => {
  assert.equal(status('2026-12-25T23:30Z').item?.id, 'a');
  assert.equal(status('2026-12-25T23:30Z').label, '下一站');
  assert.equal(status('2026-12-26T02:00Z').item?.id, 'b');
});
test('inside a stop window including start is ongoing, end is exclusive', () => {
  assert.equal(status('2026-12-26T00:00Z').label, '進行中');
  assert.equal(status('2026-12-26T00:30Z').item?.id, 'a');
  assert.equal(status('2026-12-26T01:00Z').label, '下一站');
});
test('after last stop reports finished with nearest later itinerary day', () => {
  assert.deepEqual(status('2026-12-26T06:00Z'), { label: '今天的行程已結束', date: '2026-12-26', laterDay: 3 });
  assert.equal(status('2026-12-26T06:00Z', stops.slice(0, 2)).laterDay, undefined);
});
test('empty day and ticket-only day never imply an itinerary', () => {
  assert.equal(status('2026-12-27T00:00Z').label, '今天還沒排行程');
  const ticket = { ...stops[0], item_type: 'ticket' as const };
  assert.equal(todayStatus([ticket], '2026-12-26', 'Asia/Seoul', new Date('2026-12-26T00:00Z')).label, '今天還沒排行程');
});
test('untimed stops stay unknown, including after timed stops finish', () => {
  const untimed = { ...stops[0], id: 'unknown', start_time: null, end_time: null };
  assert.equal(status('2026-12-26T07:00Z', [untimed]).label, '時間待定');
  assert.equal(status('2026-12-26T07:00Z', [...stops, untimed]).item?.id, 'unknown');
});
test('fixed trip zone crosses midnight independently of browser TZ; Day 0 mapping', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'America/Los_Angeles';
    assert.equal(status('2026-12-25T23:30Z').date, '2026-12-26');
    assert.equal(status('2026-12-25T23:30Z').label, '下一站');
    assert.equal(todayStatus(stops.map(s => ({ ...s, day: s.day - 1 })), '2026-12-26', 'Asia/Seoul', new Date('2026-12-25T23:30Z'), true).item?.id, 'a');
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});
test('cross-day transport names the day and explicitly labels clock zones', () => {
  assert.equal(todayTransportLabel('2026-12-30T18:00', 'Asia/Seoul', '2026-12-30T19:40', 'Asia/Taipei', '2026-12-26'), '12/30 · 18:00 當地時間 → 19:40 當地時間');
  assert.match(todayTransportLabel('2026-12-27T18:00', 'Asia/Seoul', null, null, '2026-12-26'), /^明天 ·/);
  assert.match(todayTransportLabel('2026-12-26T18:00', 'Asia/Seoul', '2026-12-27T01:00', 'Asia/Taipei', '2026-12-26'), /^今天 ·.*12\/27 01:00 當地時間$/);
});

test('persisted itinerary zone and stable legacy fallback never follow browser or current stay', () => {
  const now = new Date('2026-12-26T00:00Z');
  const stays = [{ id: 'b', check_in_local: '2026-12-28T15:00', tz: 'Asia/Tokyo' }, { id: 'a', check_in_local: '2026-12-26T15:00', tz: 'Asia/Seoul' }];
  assert.equal(fixedItineraryZone(undefined, now, [], stays), 'Asia/Seoul');
  assert.equal(fixedItineraryZone(undefined, new Date('2026-12-29T00:00Z'), [], stays), 'Asia/Seoul');
  assert.equal(fixedItineraryZone('Asia/Taipei', now, [], stays), 'Asia/Taipei');
  assert.equal(fixedItineraryZone('Asia/Taipei', now, [{ start_date: '2026-12-26', end_date: '2026-12-30', timezone: 'Asia/Seoul' }], stays), 'Asia/Seoul');
  assert.equal(fixedItineraryZone(undefined, now, [], [], [{ dep_local: '2026-12-26T08:00', arr_tz: 'Asia/Seoul' }]), 'Asia/Seoul');
  assert.equal(fixedItineraryZone(undefined, now), 'Asia/Taipei');
});


test('first day selection shares today calendar across midnight, destinations and device zones', () => {
  const days = [1, 2, 3, 4, 5];
  for (const device of ['America/Los_Angeles', 'UTC', 'Asia/Seoul']) {
    const previous = process.env.TZ;
    try {
      process.env.TZ = device;
      for (const [time, declared, destination, expected] of [
        ['2026-12-26T15:30Z', 'Asia/Taipei', false, 1],
        ['2026-12-26T16:00Z', 'Asia/Taipei', false, 2],
        ['2026-12-26T15:30Z', 'Asia/Seoul', false, 2],
        ['2026-12-26T15:30Z', 'Asia/Taipei', true, 2],
      ] as const) {
        const now = new Date(time);
        const zone = fixedItineraryZone(declared, now, destination ? [{ start_date: '2026-12-26', end_date: '2026-12-30', timezone: 'Asia/Seoul' }] : []);
        assert.equal(initialItineraryDay(null, '2026-12-26', days, zone, now), expected);
        assert.equal(itineraryTodayDay('2026-12-26', zone, now), expected);
        assert.equal(initialItineraryDay('1', '2026-12-26', days, zone, now), 1);
        assert.equal(initialItineraryDay('99', '2026-12-26', days, zone, now), expected);
      }
    } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
  }
});
test('first day selection retains before/after defaults and valid Day 0 links', () => {
  for (const now of ['2026-12-20T00:00Z', '2027-01-01T00:00Z']) {
    assert.equal(initialItineraryDay(null, '2026-12-26', [1, 2, 3], 'Asia/Taipei', new Date(now)), 1);
    assert.equal(initialItineraryDay('2', '2026-12-26', [1, 2, 3], 'Asia/Taipei', new Date(now)), 2);
  }
  const now = new Date('2026-12-26T16:00Z');
  assert.equal(initialItineraryDay(null, '2026-12-26', [0, 1, 2], 'Asia/Taipei', now, true), 1);
  assert.equal(initialItineraryDay('0', '2026-12-26', [0, 1, 2], 'Asia/Taipei', now, true), 0);
});

test('today flights label CJU and PUS by airport; unknown airports have no city', () => {
  for (const [code, city] of [['CJU', '濟州'], ['PUS', '釜山'], ['ZZZ', '']]) {
    const label = todayTransportLabel('2027-01-16T08:00', 'Asia/Seoul', '2027-01-16T09:00', 'Asia/Seoul', '2027-01-16', { departure: code, arrival: code });
    assert.equal(label, `今天 · 08:00${city ? ` ${city}` : ''} → 09:00${city ? ` ${city}` : ''}`);
    assert.doesNotMatch(label, /首爾/);
  }
});
