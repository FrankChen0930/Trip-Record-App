/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Synthetic unit/contract fixtures only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { money, fromDecimal, add, subtract, sumByCurrency, convert, allocate, splitEqual } from './money.ts';
const krw = (n: number | string) => money(n, 'KRW');
test('B09 exact decimal uses ISO exponents and arbitrary integer strings', () => {
  assert.deepEqual(fromDecimal('12.34', 'TWD'), money(1234, 'TWD'));
  assert.deepEqual(fromDecimal('12', 'JPY'), money(12, 'JPY'));
  assert.deepEqual(add(krw('9007199254740993'), krw(1)), krw('9007199254740994'));
  assert.deepEqual(subtract(krw(3), krw(5)), krw(-2));
  assert.throws(() => fromDecimal('1.2', 'KRW'));
  assert.throws(() => money(Number.MAX_SAFE_INTEGER + 1, 'USD'));
  assert.throws(() => money('1e3', 'USD'));
});
test('B09 currencies never add implicitly and grouped multiset preserves all amounts', () => {
  assert.throws(() => add(krw(1), money(1, 'TWD')), /mismatch/);
  assert.throws(() => subtract(krw(1), money(1, 'TWD')), /mismatch/);
  assert.deepEqual(sumByCurrency([krw(1), money(200, 'TWD'), krw(1)]), [krw(2), money(200, 'TWD')]);
});
test('B09 manual FX snapshot respects major units, direction, sign and rounding', () => {
  const snapshot = { rate: '0.0245', direction: { from: 'KRW', to: 'TWD' }, date: '2026-12-24', source: 'manual', rounding: 'half_away_from_zero' } as const;
  assert.deepEqual(convert(krw(1), snapshot).money, money(2, 'TWD'));
  assert.deepEqual(convert(krw(100000), snapshot).money, money(245000, 'TWD'));
  assert.equal(convert(krw(-10), snapshot).money.amountMinor, '-25');
  assert.equal(convert(krw(-1), { ...snapshot, rounding: 'floor' }).money.amountMinor, '-3');
  assert.equal(convert(krw(1), { ...snapshot, rounding: 'ceil' }).money.amountMinor, '3');
  assert.equal(convert(krw(-1), { ...snapshot, rounding: 'toward_zero' }).money.amountMinor, '-2');
  assert.throws(() => convert(money(1, 'USD'), snapshot));
  assert.throws(() => convert(krw(1), { ...snapshot, rate: '0' }));
  assert.deepEqual(convert(krw(1), snapshot).snapshot, snapshot);
});
test('B09 largest remainder ties follow member ID and zero shares survive', () => {
  assert.deepEqual(allocate(krw(5), [{ memberId: '乙', weight: 1 }, { memberId: '甲', weight: 1 }, { memberId: '丙', weight: 0 }]).map(s => s.money.amountMinor), ['3', '2', '0']);
  assert.deepEqual(splitEqual(krw(2), ['c', 'a', 'b']).map(s => s.money.amountMinor), ['0', '1', '1']);
  assert.throws(() => splitEqual(krw(1), ['a', 'a']));
  assert.throws(() => allocate(krw(1), [{ memberId: 'a', weight: 0 }]));
});
test('B09 allocations conserve totals for positive and refund values across many weights', () => {
  for (let n = -101; n <= 101; n++) for (let w = 1; w <= 5; w++) {
    const result = allocate(krw(n), [{ memberId: 'a', weight: w }, { memberId: 'b', weight: 3 }, { memberId: 'c', weight: 0 }]);
    assert.equal(result.reduce((sum, row) => sum + BigInt(row.money.amountMinor), BigInt(0)).toString(), String(n));
    assert.equal(result[2].money.amountMinor, '0');
  }
});
test('B09 custom decimal weights allocate exactly without floating point multiplication', () => {
  const result = allocate(krw(10), [{ memberId: 'a', weight: '0.1' }, { memberId: 'b', weight: '0.2' }, { memberId: 'c', weight: 0 }]);
  assert.deepEqual(result.map(s => s.money.amountMinor), ['3', '7', '0']);
  assert.throws(() => allocate(krw(10), [{ memberId: 'a', weight: 'NaN' }]));
  assert.throws(() => allocate(krw(10), [{ memberId: 'a', weight: -1 }]));
});
