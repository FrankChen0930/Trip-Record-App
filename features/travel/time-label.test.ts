import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeLabel, travelTimeLabel, zoneCity } from './time-label.ts';

test('same-day routes show local clocks, local-time labels and one date', () => {
  assert.equal(travelTimeLabel('2026-12-26 08:00:00', 'Asia/Taipei', '2026-12-26 11:30:00', 'Asia/Seoul'), '12/26 08:00 當地時間 → 11:30 當地時間');
  assert.equal(travelTimeLabel('2026-12-30T18:00', null, '2026-12-30T19:40', 'Asia/Taipei'), '12/30 18:00 → 19:40 當地時間');
});

test('overnight and date-line routes retain both supplied local dates', () => {
  assert.equal(travelTimeLabel('2026-12-31T23:30', 'Asia/Tokyo', '2027-01-01T05:00', 'Pacific/Honolulu'), '12/31 23:30 當地時間 → 01/01 05:00 當地時間');
  assert.equal(travelTimeLabel('2026-12-26', null, '2026-12-30'), '12/26 → 12/30');
});

test('missing clocks stay unknown; unknown zones use a readable final segment', () => {
  assert.equal(timeLabel(null, 'Asia/Seoul'), '時間未定');
  assert.equal(timeLabel('invalid'), '時間未定');
  assert.equal(timeLabel('2026-12-26T', null, false), '時間未定');
  assert.equal(zoneCity('constructor'), 'constructor');
  assert.equal(timeLabel('2026-12-26T09:05:59', 'America/Port_of_Spain', false), '09:05 當地時間');
  assert.equal(travelTimeLabel('2026-12-26T09:05', 'Asia/Taipei', null), '12/26 09:05 當地時間 → 時間未定');
  assert.equal(zoneCity('Asia/Kuala_Lumpur'), '吉隆坡');
});

test('flight route labels use airports, including unknown codes without a zone fallback', () => {
  for (const [code, city] of [['CJU', '濟州'], ['PUS', '釜山'], ['ZZZ', '']]) {
    const label = travelTimeLabel('2027-01-16T08:00', 'Asia/Seoul', '2027-01-16T09:00', 'Asia/Seoul', { departure: code, arrival: code });
    assert.equal(label, `01/16 08:00${city ? ` ${city}` : ''} → 09:00${city ? ` ${city}` : ''}`);
    assert.doesNotMatch(label, /首爾/);
  }
});
