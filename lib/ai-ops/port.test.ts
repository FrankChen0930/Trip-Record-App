import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseReadPort } from './port.ts';
function transport(total: number, providerError = false) {
 const ranges: number[][] = [], selects: string[] = [];
 const query = () => {
  let data: unknown[] = [];
  const builder = {
   select(s: string) { selects.push(s); return builder; }, eq() { return builder; }, in() { return builder; }, order() { return builder; },
   range(start: number, end: number) { ranges.push([start, end]); data = Array.from({ length: Math.max(0, Math.min(end + 1, total) - start) }, (_, n) => ({ member_id: `synthetic-${start + n}` })); return builder; },
   then(resolve: (v: unknown) => void) { resolve({ data, error: providerError ? new Error('PRIVATE_PROVIDER_SENTINEL') : null }); },
  };
  return builder;
 };
 const client = { from: query, rpc: query } as unknown as SupabaseClient;
 return { port: new SupabaseReadPort(client), ranges, selects };
}
test('vote, eligibility and itinerary sources page through the PostgREST cap with narrow selects', async () => {
 for (const kind of ['votes', 'eligible', 'itinerary'] as const) {
  const f = transport(1001);
  const result = kind === 'votes' ? await f.port.votes('trip', ['candidate']) : kind === 'eligible' ? await f.port.eligible('trip') : await f.port.itinerary('trip', false, 2);
  assert.equal(result.length, 1001);
  assert.deepEqual(f.ranges, [[0, 499], [500, 999], [1000, 1499]]);
  assert.ok(f.selects.every(s => !s.includes('*') && !/note|source|ticket|nickname/.test(s)));
 }
});
test('oversized result and provider errors fail explicitly rather than returning partial success', async () => {
 await assert.rejects(transport(10000).port.votes('trip', ['candidate']), /DATA_UNAVAILABLE/);
 await assert.rejects(transport(10000).port.eligible('trip'), /DATA_UNAVAILABLE/);
 await assert.rejects(transport(10000).port.itinerary('trip', true, 2), /DATA_UNAVAILABLE/);
 await assert.rejects(transport(1, true).port.votes('trip', ['candidate']), e => e instanceof Error && e.message === 'DATA_UNAVAILABLE');
 assert.deepEqual(await transport(1).port.votes('trip', []), []);
});

test('fixed timeline intersects caller-visible refs and bookings and selects no private fields', async () => {
 const calls: { table: string; columns: string; trip?: string }[] = [];
 const tables: Record<string, object[]> = {
  travel_timeline_refs: [{ ref_type: 'flight_segment', ref_id: 'visible' }, { ref_type: 'flight_segment', ref_id: 'denied-by-booking-rls' }, { ref_type: 'lodging_stay', ref_id: 'stay' }],
  flight_segments: [{ id: 'visible', trip_id: 'trip', flight_no: 'SYN101', dep_airport: 'TPE', arr_airport: 'ICN', dep_local: '2035-01-16T23:30:00', arr_local: '2035-01-17T03:00:00', dep_tz: 'Asia/Taipei', arr_tz: 'Asia/Seoul', notes: 'PRIVATE_SENTINEL' }, { id: 'no-ref', trip_id: 'trip' }],
  lodging_stays: [{ id: 'stay', trip_id: 'trip', name: '合成住宿', check_in_local: '2035-01-16T15:00:00', check_out_local: '2035-01-18T11:00:00', tz: 'Asia/Seoul', booking_code: 'PRIVATE_SENTINEL' }],
 };
 const client = { from(table: string) {
  const call = { table, columns: '', trip: '' }; calls.push(call);
  const builder = { select(columns: string) { call.columns = columns; return builder; }, eq(key: string, value: string) { assert.equal(key, 'trip_id'); call.trip = value; return builder; }, order() { return builder; }, range() { return builder; }, then(resolve: (value: unknown) => void) { resolve({ data: tables[table], error: null }); } };
  return builder;
 } } as unknown as SupabaseClient;
 const result = await new SupabaseReadPort(client).fixed('trip');
 assert.deepEqual(result.map(r => r.id), ['visible', 'stay']);
 assert.equal(result[0].startTimezone, 'Asia/Taipei'); assert.equal(result[0].endTimezone, 'Asia/Seoul');
 assert.equal(result[1].startTimezone, result[1].endTimezone);
 assert.doesNotMatch(JSON.stringify(result), /SENTINEL|booking_code|notes/);
 assert.deepEqual(calls.map(c => c.table), ['travel_timeline_refs', 'flight_segments', 'lodging_stays']);
 assert.ok(calls.every(c => c.trip === 'trip' && !/\*|booking|ticket|notes|created_by/.test(c.columns)));
 await assert.rejects(transport(10000).port.fixed('trip'), /DATA_UNAVAILABLE/);
 await assert.rejects(transport(1, true).port.fixed('trip'), /DATA_UNAVAILABLE/);
});

test('destination setting uses the caller RPC and fails closed on missing or invalid data', async () => {
 for (const value of [{ day_zero: true }, { day_zero: false }, null, {}, { day_zero: 'true' }]) {
  const calls: string[] = [];
  const client = { async rpc(fn: string, args: object) {
   assert.deepEqual(args, { p_trip: 'trip' }); calls.push(fn);
   if (fn === 'app_trip_authorization_facts') return { data: { legacyGroupEdit: false }, error: null };
   assert.equal(fn, 'app_destinations_read'); return { data: value, error: null };
  } } as unknown as SupabaseClient;
  const port = new SupabaseReadPort(client);
  if (value && typeof value.day_zero === 'boolean') assert.equal(await port.dayZero('trip'), value.day_zero);
  else await assert.rejects(port.dayZero('trip'), /DATA_UNAVAILABLE/);
  assert.deepEqual(calls, ['app_trip_authorization_facts', 'app_destinations_read']);
 }
});

test('legacy Day 1 requires current caller qualification and never opens destination settings', async () => {
 let qualified = true;
 const client = { async rpc(fn: string, args: object) {
  assert.equal(fn, 'app_trip_authorization_facts'); assert.deepEqual(args, { p_trip: 'trip' });
  return { data: qualified ? { legacyGroupEdit: true } : null, error: qualified ? null : new Error('revoked') };
 } } as unknown as SupabaseClient;
 const port = new SupabaseReadPort(client);
 assert.equal(await port.dayZero('trip'), false);
 qualified = false;
 await assert.rejects(port.dayZero('trip'), /DATA_UNAVAILABLE/);
});
