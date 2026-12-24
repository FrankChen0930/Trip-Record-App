import { allocate, convert, currencyExponents, fromDecimal, money, sumByCurrency } from '../../lib/domain/money.ts';
import type { Currency, Money } from '../../lib/domain/money.ts';
import { varianceReport } from '../../lib/domain/budget.ts';
import type { BudgetCategory, CategoryBudget } from '../../lib/domain/budget.ts';
import type { Expense, Member } from '../../lib/types.ts';
export interface FxRate { trip_id: string; currency: Currency; rate_to_base: string; source: 'manual'; recorded_at: string; recorded_by: string; note?: string | null }
export interface BudgetRow { trip_id: string; category: BudgetCategory; custom_label: string; scope: 'trip' | 'person'; member_id: string; currency: Currency; amount_minor: string }
export const categoryLabels: Record<BudgetCategory, string> = { flights: '機票', lodging: '住宿', food: '餐飲', transport: '交通', tickets: '景點門票', shopping: '購物', other: '其他', custom: '自訂' };
export const kindLabels = { actual: '實支', planned: '預估', prepaid: '已付款（未記帳）' };
export function currencyCode(value: string): Currency {
  if (!Object.hasOwn(currencyExponents, value)) throw new Error(`尚未支援幣別：${value}`);
  return value as Currency;
}
export function expenseMoney(exp: Expense): Money {
  const currency = currencyCode(exp.currency ?? 'TWD');
  if (exp.amount_minor != null) return money(exp.amount_minor, currency);
  if (currency !== 'TWD') return fromDecimal(String(exp.amount), currency);
  // Match PostgreSQL round(amount * 100) for legacy clients, including half cents.
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(exp.amount));
  if (!match) throw new Error('歷史金額格式待確認');
  const fraction = match[3] ?? '';
  let minor = BigInt(match[2] + fraction.slice(0, 2).padEnd(2, '0'));
  if (Number(fraction[2] ?? '0') >= 5) minor += BigInt(1);
  return money(((match[1] ? -minor : minor)).toString(), currency);
}
export function decimal(value: Money): string {
  const exponent = currencyExponents[value.currency];
  const raw = BigInt(value.amountMinor), sign = raw < BigInt(0) ? '-' : '';
  const digits = (raw < BigInt(0) ? -raw : raw).toString().padStart(exponent + 1, '0');
  return sign + (exponent ? `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}` : digits);
}
export function formatMoney(value: Money): string {
  const [whole, fraction] = decimal(value).split('.');
  return `${value.currency} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction && /[1-9]/.test(fraction) ? `.${fraction}` : ''}`;
}
export function baseMoney(exp: Expense, base: Currency, rates: readonly FxRate[]) {
  const original = expenseMoney(exp);
  if (original.currency === base) return { value: original, rate: '1', source: '原幣', recordedAt: null };
  const rate = exp.fx_rate_to_base ?? rates.find(r => r.currency === original.currency)?.rate_to_base;
  if (rate == null) throw new Error(`缺少匯率：${original.currency} → ${base}`);
  const recordedAt = exp.fx_recorded_at ?? rates.find(r => r.currency === original.currency)?.recorded_at;
  return { value: convert(original, { rate: String(rate), direction: { from: original.currency, to: base }, date: (recordedAt ?? '1970-01-01').slice(0, 10), source: 'manual', rounding: 'half_away_from_zero' }).money,
    recordedAt: recordedAt ?? null, rate: String(rate), source: exp.fx_rate_to_base == null ? '手動旅程匯率（尚無付款快照）' : '手動付款快照' };
}
/** Legacy names are resolved once; all allocation, balances and transfers use stable IDs. */
export function currencySettlement(members: Member[], expenses: Expense[], base: Currency, rates: readonly FxRate[]) {
  const balances = Object.fromEntries(members.map(m => [m.id, BigInt(0)]));
  const paid = { ...balances }, owed = { ...balances };
  const warnings: string[] = [], usedRates: string[] = [];
  const resolve = (name: string) => {
    const found = members.filter(m => m.id === name || m.nickname === name);
    if (found.length !== 1) throw new Error(`成員關聯待確認：${name}`);
    return found[0].id;
  };
  for (const exp of expenses.filter(e => !e.kind || e.kind === 'actual' || e.is_transfer)) {
    try {
      const converted = baseMoney(exp, base, rates);
      const payer = resolve(exp.payer), participants = exp.participants.map(resolve);
      if (!participants.length || new Set(participants).size !== participants.length) throw new Error('分攤對象待確認');
      let shares;
      if (exp.split_type === 'custom') {
        if (!exp.split_details || Object.keys(exp.split_details).some(n => !exp.participants.includes(n))) throw new Error('自訂分攤待確認');
        const weights = exp.participants.map(n => ({ memberId: resolve(n), weight: fromDecimal(String(exp.split_details?.[n] ?? 0), expenseMoney(exp).currency).amountMinor }));
        const total = weights.reduce((s, w) => s + BigInt(w.weight), BigInt(0));
        if (total !== BigInt(expenseMoney(exp).amountMinor)) throw new Error('自訂分攤總和不等於支出');
        shares = total === BigInt(0) ? weights.map(w => ({ memberId: w.memberId, money: money(0, base) })) : allocate(converted.value, weights);
      } else shares = allocate(converted.value, participants.map(memberId => ({ memberId, weight: 1 })));
      if (!exp.is_transfer) {
        paid[payer] += BigInt(converted.value.amountMinor);
        shares.forEach(s => { owed[s.memberId] += BigInt(s.money.amountMinor); });
      }
      balances[payer] += BigInt(converted.value.amountMinor);
      shares.forEach(s => { balances[s.memberId] -= BigInt(s.money.amountMinor); });
      if (expenseMoney(exp).currency !== base) usedRates.push(`${exp.item_name}：${expenseMoney(exp).currency} → ${base} ${converted.rate}，${converted.source}，${converted.recordedAt ?? '日期待確認'}`);
    } catch (error) { warnings.push(`${exp.item_name}：${(error as Error).message}`); }
  }
  const debtors = Object.entries(balances).filter(([, n]) => n < BigInt(0)).map(([id, n]) => ({ id, n: -n }));
  const creditors = Object.entries(balances).filter(([, n]) => n > BigInt(0)).map(([id, n]) => ({ id, n }));
  const transfers: { from: string; to: string; amount: Money }[] = [];
  let i = 0, j = 0;
  if (!warnings.length) while (i < debtors.length && j < creditors.length) {
    const amount = debtors[i].n < creditors[j].n ? debtors[i].n : creditors[j].n;
    transfers.push({ from: debtors[i].id, to: creditors[j].id, amount: money(amount.toString(), base) });
    debtors[i].n -= amount; creditors[j].n -= amount;
    if (debtors[i].n === BigInt(0)) i++;
    if (creditors[j].n === BigInt(0)) j++;
  }
  return { balances: warnings.length ? null : balances, paid, owed, transfers, warnings, usedRates };
}
export function currencyTotals(expenses: Expense[], base: Currency, rates: readonly FxRate[]) {
  const rows = expenses.filter(e => !e.is_transfer && (!e.kind || e.kind === 'actual'));
  let grouped: Money[];
  try { grouped = sumByCurrency(rows.map(expenseMoney)); }
  catch (error) { return { grouped: [], base: null, warning: `原幣金額待確認：${(error as Error).message}` }; }
  try { return { grouped, base: rows.reduce((sum, e) => sum + BigInt(baseMoney(e, base, rates).value.amountMinor), BigInt(0)).toString(), warning: '' }; }
  catch (error) { return { grouped, base: null, warning: (error as Error).message }; }
}
export function budgetSummary(expenses: Expense[], budgets: BudgetRow[], memberId?: string, members: Member[] = []) {
  const limits: CategoryBudget[] = budgets.map(b => ({ category: b.category, customLabel: b.custom_label, scope: b.scope, memberId: b.member_id, amount: money(b.amount_minor, b.currency) }));
  return varianceReport(limits, expenses.filter(e => e.kind === 'planned' && !e.is_transfer).map(e => ({ id: e.id, category: e.category ?? 'other', customLabel: e.custom_label ?? '', unit: 'group', unitPrice: expenseMoney(e), quantity: 1, participants: e.participants.map(n => members.find(m => m.id === n || m.nickname === n)?.id ?? n), selected: true })),
    expenses.filter(e => (!e.kind || e.kind === 'actual') && !e.is_transfer).map(e => ({ id: e.id, category: e.category ?? 'other', customLabel: e.custom_label ?? '', amount: expenseMoney(e), kind: 'expense', confirmed: true,
      memberAmounts: (() => {
        const resolve = (name: string) => members.find(m => m.id === name)?.id ?? (members.filter(m => m.nickname === name).length === 1 ? members.find(m => m.nickname === name)!.id : name);
        try {
          const amount = expenseMoney(e);
          const shares = e.participants.map(n => ({ memberId: resolve(n), weight: e.split_type === 'custom' ? fromDecimal(String(e.split_details?.[n] ?? 0), amount.currency).amountMinor : '1' }));
          if (e.split_type === 'custom' && shares.reduce((n, r) => n + BigInt(r.weight), BigInt(0)) !== BigInt(amount.amountMinor)) return undefined;
          if (BigInt(amount.amountMinor) === BigInt(0)) return shares.map(s => ({ memberId: s.memberId, amount: money(0, amount.currency) }));
          return allocate(amount, shares).map(s => ({ memberId: s.memberId, amount: s.money }));
        } catch { return undefined; }
      })() })), memberId);
}
