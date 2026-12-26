import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getTripStatus, tripDays, tripTotals, pickFeaturedTrip, postcardRotation } from './tripStats.ts';

const trip = (id: string, start_date: string, end_date: string | null = null) => ({ id, start_date, end_date });
const today = '2026-11-29';

test('日期邊界包含起訖日，無結束日持續旅行', () => {
  assert.equal(getTripStatus(trip('a', today, today), today).currentDay, 1);
  assert.equal(getTripStatus(trip('a', '2026-11-28'), today).label, '旅行中 Day 2');
  assert.equal(getTripStatus(trip('a', '2026-11-30'), today).label, '1 天後出發');
  assert.equal(getTripStatus(trip('a', '2026-11-20', '2026-11-28'), today).label, '1 天前結束');
});

test('以日曆日計算，跨月、閏年及夏令時間不影響天數', () => {
  assert.equal(tripDays(trip('a', '2024-02-28', '2024-03-01')), 3);
  assert.equal(tripDays(trip('a', '2026-03-07', '2026-03-09')), 3);
  assert.equal(tripDays(trip('a', today)), 0);
  assert.equal(tripDays(trip('a', '2026-12-01', today)), 3);
  assert.deepEqual(tripTotals([]), { trips: 0, days: 0 });
  assert.deepEqual(tripTotals([trip('a', today, today), trip('b', today)]), { trips: 2, days: 1 });
});

test('精選優先進行中，再最近未來，最後最近結束；不改動輸入排序', () => {
  const past = trip('past', '2026-10-01', '2026-11-20');
  const recent = trip('recent', '2026-11-21', '2026-11-28');
  const next = trip('next', '2026-12-01');
  const far = trip('far', '2027-01-01');
  const active = trip('active', today);
  const list = [far, past, next, recent, active];
  assert.equal(pickFeaturedTrip(list, today)?.id, 'active');
  assert.equal(pickFeaturedTrip(list.slice(0, 4), today)?.id, 'next');
  assert.equal(pickFeaturedTrip([past, recent], today)?.id, 'recent');
  assert.equal(pickFeaturedTrip([], today), null);
  assert.equal(list[0].id, 'far');
});

test('明信片旋轉固定且在正負三度內，大量旅程不受限制', () => {
  for (let i = 0; i < 40; i++) {
    const id = `trip-${i}`;
    assert.equal(postcardRotation(id), postcardRotation(id));
    assert.ok(Math.abs(postcardRotation(id)) <= 3);
  }
  const trips = Array.from({ length: 40 }, (_, i) => trip(`${i}`, '2026-01-01', '2026-01-02'));
  assert.equal(tripTotals(trips).trips, 40);
});


test('首頁徽章依旅程時區跨午夜，和今天卡共用同一個時間點', () => {
  const korea = { ...trip('korea', '2026-12-26', '2026-12-30'), start_timezone: 'Asia/Taipei' };
  assert.equal(getTripStatus(korea, new Date('2026-12-26T15:30:00Z')).label, '旅行中 Day 1');
  assert.equal(getTripStatus(korea, new Date('2026-12-26T16:00:00Z')).label, '旅行中 Day 2');
  assert.equal(getTripStatus({ ...korea, start_timezone: 'Asia/Seoul' }, new Date('2026-12-26T15:30:00Z')).label, '旅行中 Day 2');
  assert.equal(getTripStatus({ ...korea, start_timezone: 'invalid' }, new Date('2026-12-26T16:00:00Z')).label, '旅行中 Day 2');
  assert.equal(pickFeaturedTrip([korea], new Date('2026-12-25T16:00:00Z'))?.id, korea.id);
});
