import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePlanBundle } from './data.ts';

test('successful empty plan responses are empty lists', () => {
  const empty = { data: null, error: null };
  assert.deepEqual(resolvePlanBundle(empty, empty, empty), { itinerary: [], accommodations: [], bucketList: [] });
});
for (const source of [0, 1, 2]) {
  test(`plan source ${source} failure is propagated even alongside successful responses`, () => {
    const results = Array.from({ length: 3 }, () => ({ data: [], error: null as unknown }));
    const failure = { message: 'Synthetic query failure', code: 'TEST' };
    results[source].error = failure;
    assert.throws(() => resolvePlanBundle(results[0], results[1], results[2]), error => error === failure);
  });
}
