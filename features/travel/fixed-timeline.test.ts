import test from 'node:test';
import assert from 'node:assert/strict';
import { fixedTimelineRows, type TimelineSlot } from './fixed-timeline.ts';
import type { SharedItem } from '../travel-mates/model.ts';

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { instant } from './selection.ts';
import { travelTimeLabel } from './time-label.ts';

const require = createRequire(import.meta.url);
const componentCode = ts.transpileModule(readFileSync(new URL('./FixedTimeline.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
function renderTimeline(owner: boolean, error = false, selectedSlot?: TimelineSlot) {
  const icon = () => null;
  const dependencies: Record<string, unknown> = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    'next/link': { default: 'a' },
    '@/features/travel-mates/MatesProvider': { useMates: () => ({ data: { items: defaults.shared, participants: defaults.participants } }) },
    './fixed-timeline': { fixedTimelineRows },
    '@tanstack/react-query': { useQuery: () => ({ data: refs, isError: error }) },
    '@/lib/supabase/client': {},
    'lucide-react': { Plane: icon, BedDouble: icon, LockKeyhole: icon },
    '@/features/members/hooks/useCurrentMember': { useCurrentMember: () => ({ myId: 'viewer' }) },
    './hooks': { useTravel: () => ({ data: { flights: owner ? [flight] : [], stays: owner ? [stay] : [] } }) },
    './selection': { instant }, './payments': { hotelChanges: () => [] },
    '@/components/ui': { Bubble: icon }, './time-label': { travelTimeLabel },
  };
  const exports = {} as { FixedTimeline: ComponentType<{ tripId: string; date: string; items: []; slot?: TimelineSlot }> };
  new Function('require', 'exports', componentCode)((name: string) => {
    assert.ok(name in dependencies, `Unexpected dependency ${name}`);
    return dependencies[name];
  }, exports);
  return renderToStaticMarkup(createElement(exports.FixedTimeline, { tripId: 'trip', date: defaults.date, items: [], slot: selectedSlot }));
}

const flight = { id: 'flight', flight_no: 'ZZ101', dep_airport: 'TPE', arr_airport: 'ICN', dep_local: '2035-01-16T09:00:00', arr_local: '2035-01-16T12:00:00', dep_tz: 'Asia/Taipei', arr_tz: 'Asia/Seoul' };
const stay = { id: 'stay', name: '合成首爾旅店', check_in_local: '2035-01-16T15:00:00', check_out_local: '2035-01-18T11:00:00', tz: 'Asia/Seoul' };
const sharedFlight: SharedItem = { id: 'shared-flight', trip_id: 'trip', kind: 'flight', source_id: 'flight', version: 1, status: 'booked', assignee: 'mate', summary: { ...flight, name: '航班' } };
const sharedStay: SharedItem = { ...sharedFlight, id: 'shared-stay', kind: 'lodging', source_id: 'stay', summary: { name: stay.name, check_in: '2035-01-16', check_out: '2035-01-18' } };
const defaults = { tripId: 'trip', date: '2035-01-16', flights: [], stays: [], refs: [], shared: [sharedFlight, sharedStay], participants: [{ id: 'mate', nickname: '旅伴' }] };
const refs = [{ ref_type: 'flight_segment', ref_id: 'flight' }, { ref_type: 'lodging_stay', ref_id: 'stay' }];
const slot = (from: string, to: string, last = false): TimelineSlot => ({ from, to, first: from === '00:00', last });

test('owner visible sources produce one merged flight and stay with existing source times', () => {
  const rows = fixedTimelineRows({ ...defaults, flights: [flight], stays: [stay], refs });
  assert.equal(rows.flights.length, 1);
  assert.equal(rows.stays.length, 1);
  assert.equal(rows.flights[0].id, flight.id);
  assert.equal(rows.stays[0].check_in_local, stay.check_in_local);
  assert.equal(rows.stays[0].tz, stay.tz);
  assert.equal(rows.flights[0].href, '/trip/trip/wallet#shared-shared-flight');
  assert.equal(rows.flights[0].assignment, '負責人：旅伴 · 已預訂');
});

test('friend with no private source gets one summary row with the same title, assignment and wallet link', () => {
  const friend = fixedTimelineRows({ ...defaults, refs });
  const owner = fixedTimelineRows({ ...defaults, flights: [flight], stays: [stay], refs });
  assert.equal(friend.flights.length, 1);
  assert.equal(friend.stays.length, 1);
  assert.equal(friend.flights[0].title, '固定航班 · ZZ101 TPE → ICN');
  assert.equal(friend.stays[0].title, '固定住宿 · 合成首爾旅店');
  for (const kind of ['flights', 'stays'] as const) {
    assert.equal(friend[kind][0].title, owner[kind][0].title);
    assert.equal(friend[kind][0].assignment, owner[kind][0].assignment);
    assert.equal(friend[kind][0].href, owner[kind][0].href);
  }
  assert.equal(friend.stays[0].check_in_local, '2035-01-16');
  assert.equal(friend.stays[0].tz, '');
});

test('shared lodging includes check-in and intervening nights, excludes check-out', () => {
  for (const [date, count] of [['2035-01-15', 0], ['2035-01-16', 1], ['2035-01-17', 1], ['2035-01-18', 0]]) {
    assert.equal(fixedTimelineRows({ ...defaults, date }).stays.length, count, date);
  }
});

test('shared flight includes both local departure and arrival dates and uses the source date rule', () => {
  const shared = [{ ...sharedFlight, summary: { ...sharedFlight.summary, arr_local: '2035-01-17T01:00:00' } }];
  for (const [date, count] of [['2035-01-15', 0], ['2035-01-16', 1], ['2035-01-17', 1], ['2035-01-18', 0]]) {
    assert.equal(fixedTimelineRows({ ...defaults, shared, date }).flights.length, count, date);
  }
  const reversed = [{ ...sharedFlight, summary: { ...sharedFlight.summary, arr_local: '2035-01-15T22:00:00' } }];
  assert.equal(fixedTimelineRows({ ...defaults, shared: reversed }).flights.length, 0);
});

test('slot boundaries apply equally to source and summary rows; lodging appears only in last slot', () => {
  for (const source of [false, true]) {
    const input = { ...defaults, flights: source ? [flight] : [], stays: source ? [stay] : [], refs };
    assert.equal(fixedTimelineRows({ ...input, slot: slot('00:00', '09:00') }).flights.length, 0);
    assert.equal(fixedTimelineRows({ ...input, slot: slot('09:00', '12:00') }).flights.length, 1);
    assert.equal(fixedTimelineRows({ ...input, slot: slot('12:00', '24:00', true) }).flights.length, 0);
    assert.equal(fixedTimelineRows({ ...input, slot: slot('09:00', '12:00') }).stays.length, 0);
    assert.equal(fixedTimelineRows({ ...input, slot: slot('12:00', '24:00', true) }).stays.length, 1);
  }
  const shared = [{ ...sharedFlight, summary: { ...sharedFlight.summary, arr_local: '2035-01-17T01:00:00' } }];
  assert.equal(fixedTimelineRows({ ...defaults, shared, date: '2035-01-17', slot: slot('00:00', '08:00') }).flights.length, 1);
  assert.equal(fixedTimelineRows({ ...defaults, shared, date: '2035-01-17', slot: slot('08:00', '24:00', true) }).flights.length, 0);
});

test('cancelled shared bookings remain visible with cancelled status, matching wallet rule', () => {
  const shared = defaults.shared.map(item => ({ ...item, status: 'cancelled' as const }));
  const rows = fixedTimelineRows({ ...defaults, shared });
  assert.equal(rows.flights.length, 1);
  assert.equal(rows.stays.length, 1);
  assert.equal(rows.flights[0].assignment, '負責人：旅伴 · 已取消');
  assert.equal(rows.stays[0].assignment, '負責人：旅伴 · 已取消');
});

test('standalone and unreferenced-source shared items render; trip and kind scope prevent false merges', () => {
  for (const source_id of [null, undefined, 'missing']) {
    assert.equal(fixedTimelineRows({ ...defaults, shared: [{ ...sharedFlight, source_id }] }).flights.length, 1);
  }
  assert.equal(fixedTimelineRows({ ...defaults, flights: [flight] }).flights.length, 1);
  assert.equal(fixedTimelineRows({ ...defaults, shared: [{ ...sharedFlight, trip_id: 'other' }] }).flights.length, 0);
  const rows = fixedTimelineRows({ ...defaults, flights: [flight], refs, shared: [{ ...sharedStay, source_id: flight.id }] });
  assert.equal(rows.flights.length, 1);
  assert.equal(rows.stays.length, 1);
  assert.equal(rows.flights[0].assignment, '負責人：未指派 · 待確認');
  assert.equal(rows.flights[0].href, '/trip/trip/wallet#booking-flight-flight');
});

test('timeline projections never copy private fields or unrelated summary fields from either path', () => {
  const privateFields = { notes: 'PRIVATE', booking_code: 'PRIVATE', passenger_names: 'PRIVATE', price_minor: 'PRIVATE', ticket_url: 'PRIVATE', address: 'PRIVATE', description: 'PRIVATE', map_url: 'PRIVATE' };
  const shared = defaults.shared.map(item => ({ ...item, summary: { ...item.summary, ...privateFields } }));
  for (const source of [false, true]) {
    const rows = fixedTimelineRows({ ...defaults, shared, refs, flights: source ? [{ ...flight, ...privateFields }] : [], stays: source ? [{ ...stay, ...privateFields }] : [] });
    assert.equal(JSON.stringify(rows).includes('PRIVATE'), false);
    for (const row of [...rows.flights, ...rows.stays]) {
      for (const key of Object.keys(privateFields)) assert.equal(Object.hasOwn(row, key), false, key);
    }
  }
});

// Exercise the actual JSX as well as the selection helper, without a browser/server.
test('actual timeline JSX renders each owner/friend booking once with the same classes and assignment', () => {
  for (const owner of [true, false]) {
    const html = renderTimeline(owner);
    assert.equal((html.match(/固定航班 · ZZ101 TPE → ICN/g) ?? []).length, 1);
    assert.equal((html.match(/固定住宿 · 合成首爾旅店/g) ?? []).length, 1);
    assert.equal((html.match(/class="detail-fixed-stop"/g) ?? []).length, 2);
    assert.equal((html.match(/class="detail-fixed-assignment">負責人：旅伴 · 已預訂/g) ?? []).length, 2);
    assert.ok(html.includes('href="/trip/trip/wallet#shared-shared-flight"'));
    assert.ok(html.includes('href="/trip/trip/wallet#shared-shared-stay"'));
  }
});

test('actual timeline JSX retains refs error alert only for unslotted or first slot', () => {
  assert.match(renderTimeline(false, true), /<p role="alert">固定行程載入失敗，請重新整理。<\/p>/);
  assert.match(renderTimeline(false, true, slot('00:00', '09:00')), /role="alert"/);
  assert.doesNotMatch(renderTimeline(false, true, slot('09:00', '24:00', true)), /role="alert"/);
  assert.doesNotMatch(renderTimeline(false), /role="alert"/);
});

test('rendered timeline flight cities follow CJU/PUS codes and stay clocks never guess Seoul', () => {
  const original = { dep: flight.dep_airport, arr: flight.arr_airport };
  try {
    for (const [code, city] of [['CJU', '濟州'], ['PUS', '釜山'], ['ZZZ', '']]) {
      flight.dep_airport = code;
      flight.arr_airport = code;
      sharedFlight.summary.dep_airport = code;
      sharedFlight.summary.arr_airport = code;
      for (const owner of [true, false]) {
        const html = renderTimeline(owner);
        const times = [...html.matchAll(/<p class="[^"]*detail-fixed-time[^"]*"[^>]*>(.*?)<\/p>/g)].map(match => match[1]);
        assert.equal(times.length, 2);
        assert.doesNotMatch(times.join(' '), /首爾/);
        assert.equal(times[0], `01/16 09:00${city ? ` ${city}` : ''} → 12:00${city ? ` ${city}` : ''}`);
        if (owner) assert.match(times[1], /15:00 當地時間.*11:00 當地時間/);
      }
    }
  } finally {
    flight.dep_airport = original.dep;
    flight.arr_airport = original.arr;
    sharedFlight.summary.dep_airport = original.dep;
    sharedFlight.summary.arr_airport = original.arr;
  }
});
