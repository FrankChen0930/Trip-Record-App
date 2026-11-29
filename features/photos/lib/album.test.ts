import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localDate, tripEnded, selectedDay, orderAlbum } from './album.ts';

test('旅程結束必須早於本地今天，缺少日期不可開啟', () => {
  const today = localDate(new Date(2026, 10, 30, 0, 1));
  assert.equal(today, '2026-11-30');
  assert.equal(tripEnded('2026-11-29', today), true);
  for (const date of [null, '', 'bad', '2026-00-10', '2026-02-30', '2026-11-30', '2026-12-01']) assert.equal(tripEnded(date, today), false);
});
test('偏好有效時還原，過期或不合法偏好回退合適預設', () => {
  assert.equal(selectedDay(null, [0, 1, 2], true), 'all');
  assert.equal(selectedDay('2', [0, 1, 2], true), 2);
  assert.equal(selectedDay('all', [1], false), 1);
  assert.equal(selectedDay('999', [1], true), 'all');
  assert.equal(selectedDay(null, [0, 1], false), 0);
});
test('跨日排序含 Day 0，同日依拍攝時間且不修改原清單', () => {
  const photos = [{ day: 2, created_at: '2026-01-01' }, { day: 0, created_at: '2026-01-03' }, { day: 2, created_at: '2025-12-31' }];
  assert.deepEqual(orderAlbum(photos), [photos[1], photos[2], photos[0]]);
  assert.equal(photos[0].day, 2);
});
