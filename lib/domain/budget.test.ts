/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Synthetic unit/contract fixtures only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { money } from './money.ts';
import { estimateCost, paymentToLedger, orderPaymentSummary, actualExpenses, varianceReport, linkPaymentToExpense } from './budget.ts';
import type { Estimate, LedgerExpense, PaymentEvent } from './budget.ts';
const order = { id: 'demo-order', total: money(100000, 'KRW'), category: 'lodging' } as const;
const deposit: PaymentEvent = { id: 'demo-deposit', orderId: order.id, amount: money(30000, 'KRW'), kind: 'deposit', status: 'paid', payerMemberId: '甲', participantIds: ['甲', '乙'], bookedToLedger: false };
test('B09 exact contract: reject actual zero, paid 30000; accept twice one entry, pending 70000; TWD separate', () => {
  const rejected = paymentToLedger([], deposit, order, 'reject', true);
  assert.deepEqual(actualExpenses(rejected), []);
  assert.deepEqual(orderPaymentSummary(order, [deposit], rejected).actual, money(0, 'KRW'));
  assert.equal(orderPaymentSummary(order, [deposit], rejected).paid.amountMinor, '30000');
  const accepted = paymentToLedger(paymentToLedger(rejected, deposit, order, 'accept', true), deposit, order, 'accept', true);
  assert.equal(accepted.length, 1);
  assert.deepEqual(orderPaymentSummary(order, [deposit], accepted).actual, money(30000, 'KRW'));
  assert.equal(orderPaymentSummary(order, [deposit], accepted).pending.amountMinor, '70000');
  assert.equal(orderPaymentSummary(order, [deposit], accepted).paidUnbooked.amountMinor, '0');
  const twd: LedgerExpense = { id: 'demo-twd', amount: money(25000, 'TWD'), confirmed: true, kind: 'expense', category: 'food' };
  assert.deepEqual(actualExpenses([...accepted, twd]), [money(30000, 'KRW'), money(25000, 'TWD')]);
});
test('B09 installments and on-site pending do not inflate paid or actual; permission required', () => {
  const pending = { ...deposit, id: 'demo-onsite', kind: 'pay_on_site', status: 'pending', amount: money(70000, 'KRW') } as const;
  assert.equal(orderPaymentSummary(order, [deposit, pending], []).paid.amountMinor, '30000');
  assert.throws(() => paymentToLedger([], pending, order, 'accept', true));
  assert.throws(() => paymentToLedger([], deposit, order, 'accept', false));
  assert.throws(() => orderPaymentSummary(order, [deposit, deposit], []));
});
test('B09 actual excludes unconfirmed, transfers, repayments and duplicate payment references', () => {
  const [entry] = paymentToLedger([], deposit, order, 'accept', true);
  const rows: LedgerExpense[] = [entry, { ...entry, id: 'duplicate' }, { ...entry, id: 'transfer', kind: 'transfer' }, { ...entry, id: 'repay', kind: 'repayment' }, { ...entry, id: 'draft', confirmed: false }];
  assert.deepEqual(actualExpenses(rows), [money(30000, 'KRW')]);
});
test('B08 B09 estimates use units, participants and unknowns; unselected backup not charged', () => {
  const estimate: Estimate = { id: 'e', category: 'food', unit: 'person', unitPrice: money(6000, 'KRW'), quantity: 2, participants: ['甲', '乙'], selected: true };
  assert.equal(estimateCost(estimate)?.amountMinor, '24000');
  assert.equal(estimateCost({ ...estimate, unit: 'night' })?.amountMinor, '12000');
  assert.equal(estimateCost({ ...estimate, unit: 'group' })?.amountMinor, '12000');
  assert.equal(estimateCost({ ...estimate, unit: 'item' })?.amountMinor, '12000');
  assert.equal(estimateCost({ ...estimate, quantity: null }), null);
  assert.equal(estimateCost({ ...estimate, unitPrice: null }), null);
  assert.equal(estimateCost({ ...estimate, selected: false })?.amountMinor, '0');
});
test('B09 variance replaces linked estimate with actual and preserves unknown status', () => {
  const entry: LedgerExpense = { id: 'ledger-food', amount: money(5000, 'KRW'), category: 'food', confirmed: true, kind: 'expense' };
  const estimate: Estimate = { id: 'e', category: 'food', unit: 'person', unitPrice: money(6000, 'KRW'), quantity: 1, participants: ['甲'], selected: true, actualExpenseId: entry.id };
  const report = varianceReport([{ category: 'food', scope: 'trip', amount: money(10000, 'KRW') }], [estimate, { ...estimate, id: 'unknown', actualExpenseId: undefined, unitPrice: null }], [entry]).find(r => r.category === 'food')!;
  assert.deepEqual(report.projected, [money(5000, 'KRW')]);
  assert.deepEqual(report.budgetRemaining, [money(5000, 'KRW')]);
  assert.deepEqual(report.estimateMinusActual, [money(1000, 'KRW')]);
  assert.equal(report.hasUnknown, true);
});
test('B09 per-person budgets compare allocated minor units and report missing allocations unknown', () => {
  const entries = paymentToLedger([], deposit, order, 'accept', true);
  const budget = { category: 'lodging', scope: 'person', memberId: '甲', amount: money(20000, 'KRW') } as const;
  const report = varianceReport([budget], [], entries, '甲').find(r => r.category === 'lodging')!;
  assert.deepEqual(report.actual, [money(15000, 'KRW')]);
  assert.deepEqual(report.budgetRemaining, [money(5000, 'KRW')]);
  assert.equal(varianceReport([budget], [], [{ ...entries[0], memberAmounts: undefined }], '甲').find(r => r.category === 'lodging')?.hasUnknown, true);
});

test('B09 distinct custom budget categories do not combine labels', () => {
  const result = varianceReport([{ category: 'custom', customLabel: '範例通訊', scope: 'trip', amount: money(10000, 'KRW') }, { category: 'custom', customLabel: '範例保險', scope: 'trip', amount: money(20000, 'KRW') }], [], [{ id: 'e', category: 'custom', customLabel: '範例通訊', amount: money(5000, 'KRW'), kind: 'expense', confirmed: true }]);
  assert.deepEqual(result.find(r => r.customLabel === '範例通訊')?.budgetRemaining, [money(5000, 'KRW')]);
  assert.deepEqual(result.find(r => r.customLabel === '範例保險')?.budgetRemaining, [money(20000, 'KRW')]);
});
test('B09 existing expense link avoids duplicate booking and rejects changed payment identity', () => {
  const expense: LedgerExpense = { id: 'existing', amount: deposit.amount, confirmed: true, kind: 'expense', category: 'lodging' };
  const linked = linkPaymentToExpense([expense], deposit, expense.id, true);
  assert.equal(paymentToLedger(linked, deposit, order, 'accept', true).length, 1);
  assert.throws(() => paymentToLedger(linked, { ...deposit, amount: money(40000, 'KRW') }, order, 'accept', true), /conflict/);
  assert.equal(orderPaymentSummary(order, [deposit], linked).paidUnbooked.amountMinor, '0');
});

test('R2-M2 room nights cost is allocated after total; person_night is explicit', () => {
  const e: Estimate = { id: 'room', category: 'lodging', unit: 'night', unitPrice: money(100000, 'KRW'), quantity: 4, rooms: 1, participants: ['甲', '乙'], selected: true };
  assert.deepEqual(estimateCost(e), money(400000, 'KRW'));
  assert.deepEqual(estimateCost({ ...e, rooms: 2 }), money(800000, 'KRW'));
  assert.deepEqual(estimateCost({ ...e, unit: 'person_night' }), money(800000, 'KRW'));
  assert.deepEqual(varianceReport([], [e], [], '甲').find(r => r.category === 'lodging')?.planned, [money(200000, 'KRW')]);
});
test('R2-M4 payment event collision requires confirmed expense', () => {
  const [entry] = paymentToLedger([], deposit, order, 'accept', true);
  for (const collision of [{ ...entry, kind: 'transfer' as const }, { ...entry, kind: 'repayment' as const }, { ...entry, confirmed: false }]) {
    assert.throws(() => paymentToLedger([collision], deposit, order, 'accept', true), /Payment event state conflict/);
  }
  assert.deepEqual(paymentToLedger([entry], deposit, order, 'accept', true), [entry]);
});
