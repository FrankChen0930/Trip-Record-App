import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currencySettlement, currencyTotals, expenseMoney, baseMoney, budgetSummary } from './currency.ts';
import { computeBalances } from './settle.ts';
import type { Expense, Member } from '../../lib/types.ts';
const members: Member[] = ['Alpha','Beta','Gamma'].map((nickname, i) => ({ id: `demo-${i}`, nickname, real_name: nickname, created_at: '' }));
const expense = (patch: Partial<Expense> = {}): Expense => ({ id: 'demo-expense', trip_id: 'demo-trip', item_name: '合成晚餐', amount: 300, payer: 'Alpha', participants: ['Alpha','Beta','Gamma'], created_at: '', ...patch });
const rates = [{ trip_id: 'demo-trip', currency: 'KRW' as const, rate_to_base: '0.02375', source: 'manual' as const, recorded_at: '2026-12-25T00:00:00Z', recorded_by: 'demo-0' }];
test('TWD/KRW mixed settlement uses integer minor units and fixed IDs', () => {
  const rows = [expense(), expense({ id: 'demo-krw', currency: 'KRW', amount: 12000, amount_minor: '12000', payer: 'demo-1', participants: ['demo-0', 'demo-1', 'demo-2'] })];
  const result = currencySettlement(members, rows, 'TWD', rates);
  assert.deepEqual(result.balances, { 'demo-0': BigInt(10500), 'demo-1': BigInt(9000), 'demo-2': BigInt(-19500) });
  assert.equal(result.transfers.reduce((n, t) => n + BigInt(t.amount.amountMinor), BigInt(0)), BigInt(19500));
  assert.equal(currencyTotals(rows, 'TWD', rates).base, '58500');
  assert.deepEqual(currencyTotals(rows, 'TWD', rates).grouped.map(m => m.currency), ['KRW', 'TWD']);
});
test('missing rate blocks every suggestion and base total; grouped originals remain visible', () => {
  const rows = [expense(), expense({ currency: 'KRW', amount: 12000 })];
  const result = currencySettlement(members, rows, 'TWD', []);
  assert.equal(result.balances, null); assert.deepEqual(result.transfers, []);
  assert.match(result.warnings.join(), /缺少匯率/);
  assert.equal(currencyTotals(rows, 'TWD', []).base, null);
  assert.equal(currencyTotals(rows, 'TWD', []).grouped.length, 2);
});
test('KRW zero decimals, exact snapshot preservation and deterministic remainder', () => {
  assert.throws(() => expenseMoney(expense({ currency: 'KRW', amount: 1.5 })));
  const exp = expense({ currency: 'KRW', amount: 1, fx_rate_to_base: '0.015', fx_recorded_at: '2026-12-25T00:00:00Z' });
  assert.equal(baseMoney(exp, 'TWD', rates).value.amountMinor, '2');
  const result = currencySettlement(members, [exp], 'TWD', rates);
  assert.deepEqual(result.balances, { 'demo-0': BigInt(1), 'demo-1': BigInt(-1), 'demo-2': BigInt(0) });
  assert.equal(result.transfers[0].amount.amountMinor, '1');
  const krw = currencySettlement(members, [expense({ currency: 'KRW', amount: 1 })], 'KRW', []);
  assert.deepEqual(krw.balances, { 'demo-0': BigInt(0), 'demo-1': BigInt(0), 'demo-2': BigInt(0) });
});
test('custom shares preserve zero; invalid total or duplicate identity blocks settlement', () => {
  const exp = expense({ split_type: 'custom', split_details: { Alpha: 0, Beta: 300, Gamma: 0 } });
  assert.equal(currencySettlement(members, [exp], 'TWD', []).balances?.['demo-1'], BigInt(-30000));
  assert.equal(currencySettlement(members, [{ ...exp, split_details: { Alpha: 299 } }], 'TWD', []).balances, null);
  assert.equal(currencySettlement([...members, { ...members[0], id: 'duplicate' }], [exp], 'TWD', []).balances, null);
});
test('legacy TWD totals and repayment regression; planned and prepaid excluded from settlement', () => {
  const rows = [expense({ participants: ['Alpha','Beta'], amount: 200 }), expense({ amount: 100, payer: 'Beta', participants: ['Alpha'], is_transfer: true })];
  const result = currencySettlement(members, rows, 'TWD', []);
  for (const m of members) assert.equal(Number(result.balances![m.id]) / 100, computeBalances(members, rows)[m.nickname]);
  assert.deepEqual(result.transfers, []);
  assert.equal(currencyTotals(rows, 'TWD', []).base, '20000');
  for (const kind of ['planned', 'prepaid'] as const) assert.equal(currencyTotals([expense({ kind })], 'TWD', []).base, '0');
  assert.equal(currencySettlement(members, [expense({ kind: 'prepaid' })], 'TWD', []).transfers.length, 0);
});
test('category budgets compare currencies separately', () => {
  const summary = budgetSummary([expense({ category: 'food' }), expense({ kind: 'planned', currency: 'KRW', amount: 12000, category: 'food' })], [{ trip_id: 'demo-trip', category: 'food', custom_label: '', scope: 'trip', member_id: '', currency: 'TWD', amount_minor: '40000' }]);
  const food = summary.find(r => r.category === 'food')!;
  assert.equal(food.budgetRemaining[0].amountMinor, '10000');
  assert.deepEqual(food.estimateMinusActual.map(m => m.currency), ['KRW', 'TWD']);
});

test('legacy half cents match the documented migration rounding without float drift', () => {
  assert.equal(expenseMoney(expense({ amount: 1.235 })).amountMinor, '124');
  assert.equal(expenseMoney(expense({ amount: -1.235 })).amountMinor, '-124');
});
test('personal budget shares use stable IDs and deterministic cents', () => {
  const food = budgetSummary([expense({ category: 'food', amount: 10 })], [{ trip_id: 'demo-trip', category: 'food', custom_label: '', scope: 'person', member_id: 'demo-0', currency: 'TWD', amount_minor: '500' }], 'demo-0', members).find(r => r.category === 'food')!;
  assert.equal(food.actual[0].amountMinor, '334');
  assert.equal(food.budgetRemaining[0].amountMinor, '166');
});
