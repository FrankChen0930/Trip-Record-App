import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expensePayload, legacyColumns, amountStep, parseExpenseAmount, type ExpenseInput } from './payload.ts';
const input: ExpenseInput = { item_name: '合成支出', trip_id: 'demo-trip', amount: 12000, payer: 'demo-alpha', participants: ['demo-alpha'], split_type: 'equal', split_details: null, currency: 'KRW', kind: 'planned', category: 'food', fx_rate_to_base: '0.02375', fx_recorded_at: '2026-12-25T00:00:00Z' };
test('flag off strips all new fields; legacy select contains no new columns', () => {
  const { currency, kind, category, fx_rate_to_base, fx_recorded_at, ...legacy } = input;
  assert.ok(currency && kind && category && fx_rate_to_base && fx_recorded_at);
  assert.deepEqual(expensePayload(input, false), legacy);
  assert.doesNotMatch(legacyColumns, /currency|amount_minor|fx_|kind|category/);
});
test('flag on builds canonical amount and snapshot; missing rate remains null', () => {
  assert.equal(expensePayload(input, true).amount, 12000);
  assert.equal((expensePayload(input, true) as Record<string, unknown>).amount_minor, '12000');
  assert.equal((expensePayload({ ...input, currency: 'TWD', amount: 1.25, fx_rate_to_base: null }, true) as Record<string, unknown>).amount_minor, '125');
  assert.equal((expensePayload({ ...input, fx_rate_to_base: null }, true) as Record<string, unknown>).fx_source, 'none');
  assert.equal(amountStep('KRW'), '1'); assert.equal(amountStep('TWD'), '0.01');
});
test('rejects fractional KRW, unsafe/negative amount, invalid rates and inconsistent custom shares', () => {
  for (const amount of [1.5, -1, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => expensePayload({ ...input, amount }, true));
  for (const rate of ['0', '-1', 'NaN', 'Infinity', '0.123456789']) assert.throws(() => expensePayload({ ...input, fx_rate_to_base: rate }, true));
  assert.throws(() => expensePayload({ ...input, split_type: 'custom', split_details: { 'demo-alpha': 11999 } }, true));
  assert.throws(() => expensePayload({ ...input, participants: [] }, true));
});

test('numeric compatibility never silently loses a minor unit from decimal input', () => {
  assert.equal(parseExpenseAmount('12.50', 'TWD'), 12.5);
  assert.equal(parseExpenseAmount('12000', 'KRW'), 12000);
  assert.throws(() => parseExpenseAmount('90071992547409.91', 'TWD'));
  assert.throws(() => parseExpenseAmount('1.5', 'KRW'));
});
