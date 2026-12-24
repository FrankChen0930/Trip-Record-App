/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Spec §4.2. */
// @ts-expect-error TS5097: explicit extension required by Node type-stripping; project does not enable allowImportingTsExtensions.
import { add, subtract, sumByCurrency, multiply, money, splitEqual } from './money.ts';
import type { Money } from './money.ts';
export const budgetCategories = ['flights', 'lodging', 'food', 'transport', 'tickets', 'shopping', 'other', 'custom'] as const;
export type BudgetCategory = typeof budgetCategories[number];
export interface CategoryBudget { category: BudgetCategory; customLabel?: string; scope: 'trip' | 'person'; memberId?: string; amount: Money }
/** quantity is nights for night/person_night; rooms defaults to one for room-night quotes. */
export interface Estimate { id: string; category: BudgetCategory; customLabel?: string; unit: 'person' | 'item' | 'night' | 'person_night' | 'group'; rooms?: number; unitPrice: Money | null; quantity: number | null; participants: readonly string[]; selected: boolean; actualExpenseId?: string }
export function estimateCost(estimate: Estimate): Money | null {
  if (!estimate.selected) return estimate.unitPrice ? money(0, estimate.unitPrice.currency) : null;
  if (estimate.unitPrice === null || estimate.quantity === null) return null;
  if (estimate.unit === 'night' && estimate.rooms !== undefined && (!Number.isSafeInteger(estimate.rooms) || estimate.rooms < 1)) throw new Error('Invalid room count');
  return multiply(estimate.unitPrice, estimate.quantity * (estimate.unit === 'person' || estimate.unit === 'person_night' ? estimate.participants.length : estimate.unit === 'night' ? (estimate.rooms ?? 1) : 1));
}
export interface PaymentEvent { id: string; orderId: string; amount: Money; kind: 'deposit' | 'installment' | 'pay_on_site'; status: 'paid' | 'pending'; payerMemberId: string; participantIds: readonly string[]; bookedToLedger: boolean }
export interface Order { id: string; total: Money; category: BudgetCategory; customLabel?: string }
export interface LedgerExpense { id: string; amount: Money; confirmed: boolean; kind: 'expense' | 'transfer' | 'repayment'; category: BudgetCategory; customLabel?: string; paymentEventId?: string; orderId?: string; memberAmounts?: readonly { memberId: string; amount: Money }[] }
export function paymentToLedger(entries: readonly LedgerExpense[], event: PaymentEvent, order: Order, decision: 'accept' | 'reject' | 'later', canWrite: boolean): LedgerExpense[] {
  if (!canWrite) throw new Error('Permission denied');
  if (event.orderId !== order.id || event.amount.currency !== order.total.currency) throw new Error('Payment/order mismatch');
  if (decision !== 'accept') return [...entries];
  if (event.status !== 'paid') throw new Error('Cannot book pending payment');
  const existing = entries.find(entry => entry.paymentEventId === event.id);
  if (existing) {
    if (!existing.confirmed || existing.kind !== 'expense') throw new Error('Payment event state conflict');
    if (existing.amount.currency !== event.amount.currency || existing.amount.amountMinor !== event.amount.amountMinor || existing.orderId !== order.id) throw new Error('Payment event content conflict');
    return [...entries];
  }
  const id = `payment:${event.id}`;
  if (entries.some(entry => entry.id === id)) throw new Error('Ledger ID collision');
  return [...entries, { id, amount: event.amount, confirmed: true, kind: 'expense', category: order.category, customLabel: order.customLabel, paymentEventId: event.id, orderId: order.id, memberAmounts: splitEqual(event.amount, event.participantIds).map(s => ({ memberId: s.memberId, amount: s.money })) }];
}
export function orderPaymentSummary(order: Order, events: readonly PaymentEvent[], entries: readonly LedgerExpense[]) {
  const relevant = events.filter(event => event.orderId === order.id);
  if (new Set(relevant.map(e => e.id)).size !== relevant.length) throw new Error('Duplicate payment event');
  const paid = relevant.filter(e => e.status === 'paid').reduce((n, e) => add(n, e.amount), money(0, order.total.currency));
  const booked = new Set(entries.filter(e => e.confirmed && e.kind === 'expense').map(e => e.paymentEventId));
  const paidUnbooked = relevant.filter(e => e.status === 'paid' && !booked.has(e.id)).reduce((n, e) => add(n, e.amount), money(0, order.total.currency));
  const linkedActual = actualExpenses(entries.filter(e => e.orderId === order.id || relevant.some(event => event.id === e.paymentEventId)));
  if (linkedActual.some(a => a.currency !== order.total.currency)) throw new Error('Order actual currency mismatch');
  const actual = linkedActual[0] ?? money(0, order.total.currency);
  return { paid, actual, pending: subtract(order.total, paid), paidUnbooked, events: relevant.map(e => ({ ...e, bookedToLedger: booked.has(e.id) })) };
}
export function actualExpenses(entries: readonly LedgerExpense[]): Money[] {
  const ids = new Set<string>(), payments = new Set<string>();
  return sumByCurrency(entries.filter(e => {
    if (!e.confirmed || e.kind !== 'expense' || ids.has(e.id) || (e.paymentEventId && payments.has(e.paymentEventId))) return false;
    ids.add(e.id); if (e.paymentEventId) payments.add(e.paymentEventId); return true;
  }).map(e => e.amount));
}
export function varianceReport(budgets: readonly CategoryBudget[], estimates: readonly Estimate[], entries: readonly LedgerExpense[], memberId?: string) {
  const customLabels = [...new Set([...budgets, ...estimates, ...entries].filter(r => r.category === 'custom').map(r => r.customLabel))];
  const categories: { category: BudgetCategory; customLabel?: string }[] = [...budgetCategories.filter(c => c !== 'custom').map(category => ({ category })), ...(customLabels.length ? customLabels : [undefined]).map(customLabel => ({ category: 'custom' as const, customLabel }))];
  return categories.map(({ category, customLabel }) => {
    const matches = (row: { category: BudgetCategory; customLabel?: string }) => row.category === category && (category !== 'custom' || row.customLabel === customLabel);
    const categoryEntries = entries.filter(matches);
    const scoped = memberId ? categoryEntries.flatMap(entry => {
      if (!entry.memberAmounts) return [];
      if (new Set(entry.memberAmounts.map(s => s.memberId)).size !== entry.memberAmounts.length) throw new Error('Duplicate member share');
      const total = entry.memberAmounts.reduce((n, s) => add(n, s.amount), money(0, entry.amount.currency));
      if (total.amountMinor !== entry.amount.amountMinor) throw new Error('Shares do not equal expense');
      const share = entry.memberAmounts.find(s => s.memberId === memberId);
      return share ? [{ ...entry, amount: share.amount }] : [];
    }) : categoryEntries;
    const actual = actualExpenses(scoped);
    const selected = estimates.filter(e => matches(e) && e.selected);
    const scopedEstimateCost = (estimate: Estimate): Money | null => {
      const cost = estimateCost(estimate);
      if (!memberId || cost === null) return cost;
      if (!estimate.participants.includes(memberId)) return money(0, cost.currency);
      return splitEqual(cost, estimate.participants).find(s => s.memberId === memberId)!.money;
    };
    const costs = selected.map(scopedEstimateCost);
    const planned = sumByCurrency(costs.filter((m): m is Money => m !== null));
    const projected = sumByCurrency([...selected.filter(e => !e.actualExpenseId || !scoped.some(a => a.id === e.actualExpenseId && a.confirmed && a.kind === 'expense')).map(scopedEstimateCost).filter((m): m is Money => m !== null), ...actual]);
    const limits = sumByCurrency(budgets.filter(b => matches(b) && (memberId ? b.scope === 'person' && b.memberId === memberId : b.scope === 'trip')).map(b => b.amount));
    const differences = (base: Money[]) => sumByCurrency([...base, ...actual.map(a => money((-BigInt(a.amountMinor)).toString(), a.currency))]);
    return { category, customLabel, actual, planned, projected, hasUnknown: costs.some(m => m === null) || (!!memberId && categoryEntries.some(e => e.kind === 'expense' && e.confirmed && !e.memberAmounts)), budgetRemaining: differences(limits), estimateMinusActual: differences(planned) };
  });
}

/** Human-confirmed linking of a paid event to an existing expense, never creates a second expense. */
export function linkPaymentToExpense(entries: readonly LedgerExpense[], event: PaymentEvent, expenseId: string, canWrite: boolean): LedgerExpense[] {
  if (!canWrite) throw new Error('Permission denied');
  const entry = entries.find(e => e.id === expenseId);
  if (!entry || !entry.confirmed || entry.kind !== 'expense' || event.status !== 'paid' || entry.amount.currency !== event.amount.currency || entry.amount.amountMinor !== event.amount.amountMinor || (entry.orderId && entry.orderId !== event.orderId)) throw new Error('Expense/payment mismatch');
  if (entries.some(e => e.id !== expenseId && e.paymentEventId === event.id) || (entry.paymentEventId && entry.paymentEventId !== event.id)) throw new Error('Payment already linked');
  return entries.map(e => e.id === expenseId ? { ...e, paymentEventId: event.id, orderId: event.orderId } : e);
}
