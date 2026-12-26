import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comparisonCosts } from './comparisonCosts.ts';

test('comparison keeps currencies separate and sums repeated stops in minor units', () => {
  const candidates = [
    { id: 'a', price: 0.1, price_currency: 'USD' },
    { id: 'b', price: 0.2, price_currency: 'USD' },
    { id: 'c', price: 3000, price_currency: 'KRW' },
  ];
  assert.deepEqual(comparisonCosts(['a', 'b', 'a', 'c'].map(candidate_id => ({ candidate_id })), candidates, 'TWD'), {
    unknown: false,
    totals: [{ currency: 'KRW', amount: '3000' }, { currency: 'USD', amount: '0.40' }],
  });
});

test('unknown or unsupported prices are disclosed without hiding known free stops', () => {
  assert.deepEqual(comparisonCosts([{ candidate_id: 'free' }, { candidate_id: 'missing' }], [{ id: 'free', price: 0 }], 'TWD'), {
    unknown: true,
    totals: [{ currency: 'TWD', amount: '0.00' }],
  });
  assert.deepEqual(comparisonCosts([{ candidate_id: 'a' }], [{ id: 'a', price: 0.001, price_currency: 'USD' }], 'TWD'), { unknown: true, totals: [] });
});
