import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requireMutationRows } from './mutationResult.ts';

test('composite-key currency settings accept returned trip IDs without a synthetic id column', () => {
  assert.doesNotThrow(() => requireMutationRows({ data: [{ trip_id: 'demo-trip' }], error: null }, 'trip_id'));
  for (const data of [[], [{}], [{ currency: 'KRW' }], [{ trip_id: '' }], [{ trip_id: 41 }]]) {
    assert.throws(() => requireMutationRows({ data, error: null }, 'trip_id'), /權限/);
  }
  assert.throws(() => requireMutationRows({ data: [{ trip_id: 'demo-trip' }], error: { message: 'denied' } }, 'trip_id'), /denied/);
  assert.throws(() => requireMutationRows({ data: [{ trip_id: 'demo-trip' }], error: null }), /權限/);
});
