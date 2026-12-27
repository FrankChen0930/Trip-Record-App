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
