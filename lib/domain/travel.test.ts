/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Synthetic unit/contract fixtures only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flightMinutes, stayNights, transportSummary, offlineDefault } from './travel.ts';
import type { TransportLeg } from './travel.ts';
test('B10 B11 shared flight and multi-night stay contracts use local endpoints', () => {
  const start = { date: '2027-01-15', time: '08:00', timeZone: 'Asia/Taipei' };
  const end = { date: '2027-01-15', time: '11:30', timeZone: 'Asia/Seoul' };
  assert.equal(flightMinutes({ id: 'f', airline: '範例航空', flightNumber: 'DEMO1', journey: 'outbound', departure: start, arrival: end, departureAirport: 'TPE', arrivalAirport: 'ICN', memberIds: ['甲'] }), 150);
  assert.equal(stayNights({ id: 'h', name: '範例旅宿', checkIn: end, checkOut: { ...end, date: '2027-01-19' }, memberIds: ['甲'] }), 4);
});
test('B12 walk two trains and transfer summarize known durations; unknown stays unknown', () => {
  const legs: TransportLeg[] = ['walk', 'train', 'transfer', 'train'].map((mode, i) => ({ id: String(i), mode: mode as TransportLeg['mode'], minutes: [5, 20, 8, 15][i], memberIds: ['甲'], timing: 'estimate' }));
  assert.deepEqual(transportSummary(legs), { minutes: 48, transfers: 1, verified: false });
  assert.equal(transportSummary([{ ...legs[0], minutes: undefined, mode: 'unknown' }]).minutes, null);
});
test('B14 sensitive documents and albums unchecked; no download falsely declared available', () => {
  assert.equal(offlineDefault({ id: 'd', kind: 'ticket', sensitive: true, memberId: '甲', deviceId: 'demo' }).selected, false);
  assert.equal(offlineDefault({ id: 'a', kind: 'album', sensitive: false, memberId: '甲', deviceId: 'demo' }).selected, false);
  assert.equal(offlineDefault({ id: 'i', kind: 'itinerary', sensitive: false, memberId: '甲', deviceId: 'demo' }).state, 'not_downloaded');
});
