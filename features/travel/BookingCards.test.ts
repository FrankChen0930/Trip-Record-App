import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import * as airports from './airports.ts';
import * as walletTime from './wallet-time.ts';
import * as selection from './selection.ts';
import * as time from '../../lib/domain/time.ts';
import { compareBookingStarts } from './booking-order.ts';

const require = createRequire(import.meta.url);
function renderBooking(code: string | null, lodging = false) {
  const source = ts.transpileModule(readFileSync(new URL('./BookingCards.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const icon = () => null;
  const dependencies: Record<string, unknown> = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    'lucide-react': { Coffee: icon, MapPin: icon, Plane: icon, TrainFront: icon },
    '@/components/ui/Card': { Card: 'div' }, '@/components/scene/PlaceArt': { PlaceArt: icon },
    '@/lib/featureFlags': {}, '@/lib/domain/time': time, './selection': selection,
    './wallet-time': walletTime, './airports': airports, './booking-order': { compareBookingStarts },
    './LodgingPanel': {}, './TransportRoute': {}, './transport': {},
  };
  const exports = {} as { BookingCards: ComponentType<Record<string, unknown>> };
  new Function('require', 'exports', source)((name: string) => {
    assert.ok(name in dependencies, `Unexpected dependency ${name}`);
    return dependencies[name];
  }, exports);
  const flight = { id: 'flight', flight_no: 'ZZ101', dep_airport: code, arr_airport: code, dep_local: '2027-01-16T10:00', arr_local: '2027-01-16T11:00', dep_tz: 'Asia/Seoul', arr_tz: 'Asia/Seoul' };
  const stay = { id: 'stay', name: '合成旅店', check_in_local: '2027-01-16T15:00', check_out_local: '2027-01-18T11:00', tz: 'Asia/Seoul' };
  return renderToStaticMarkup(createElement(exports.BookingCards, {
    flights: lodging ? [] : [flight], data: { stays: lodging ? [stay] : [], passengers: [], transports: [] }, tripId: 'trip', actions: () => null,
  }));
}

test('source flight cards label CJU and PUS from IATA, even with Asia/Seoul clocks', () => {
  for (const [code, city] of [['CJU', '濟州'], ['PUS', '釜山']]) {
    const html = renderBooking(code);
    assert.ok(html.includes(`<small>${city}</small>`));
    assert.doesNotMatch(html, /首爾/);
    assert.match(html, /Asia\/Seoul/);
    assert.match(html, /10:00/);
  }
});
test('source flight unknown or missing code renders no city', () => {
  for (const code of ['ZZZ', null]) {
    const html = renderBooking(code);
    assert.doesNotMatch(html, /首爾|當地時間/);
    assert.equal((html.match(/<small><\/small>/g) ?? []).length, 2);
    if (code) assert.match(html, /<strong>ZZZ<\/strong>/);
  }
});
test('lodging in Asia/Seoul displays local time without a guessed city', () => {
  const html = renderBooking(null, true);
  assert.match(html, /15:00 當地時間/);
  assert.match(html, /11:00 當地時間/);
  assert.match(html, /Asia\/Seoul/);
  assert.doesNotMatch(html, /首爾/);
});
