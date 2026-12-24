import { fromDecimal, currencyExponents } from '../../lib/domain/money.ts';
import type { Currency } from '../../lib/domain/money.ts';
import type { BudgetCategory } from '../../lib/domain/budget.ts';
export interface ExpenseInput {
  item_name: string;
  amount: number;
  payer: string;
  participants: string[];
  split_type: 'equal' | 'custom';
  split_details: Record<string, number> | null;
  trip_id: string | undefined;
  currency?: Currency;
  kind?: 'actual' | 'planned' | 'prepaid';
  category?: BudgetCategory;
  custom_label?: string;
  fx_rate_to_base?: string | null;
  fx_recorded_at?: string | null;
  is_transfer?: boolean;
}
export const legacyColumns = 'id,trip_id,item_name,amount,payer,participants,split_type,split_details,is_transfer,created_at';
export const currencyColumns = `${legacyColumns},currency,amount_minor::text,fx_rate_to_base::text,fx_source,fx_recorded_at,kind,category,custom_label`;
export function expensePayload(input: ExpenseInput, enabled: boolean) {
  const { item_name, amount, payer, participants, split_type, split_details, trip_id, is_transfer } = input;
  const legacy = { item_name, amount, payer, participants, split_type, split_details, trip_id, ...(is_transfer === undefined ? {} : { is_transfer }) };
  if (!enabled) return legacy;
  const currency = input.currency ?? 'TWD';
  const value = fromDecimal(String(amount), currency);
  if (BigInt(value.amountMinor) < BigInt(0) || !Number.isSafeInteger(Number(value.amountMinor))) throw new Error('金額超出可處理範圍');
  if (!participants.length || new Set(participants).size !== participants.length) throw new Error('請選擇分攤對象');
  if (split_type === 'custom') {
    if (!split_details || Object.keys(split_details).some(n => !participants.includes(n))) throw new Error('自訂分攤對象無效');
    const shares = participants.map(n => fromDecimal(String(split_details[n] ?? 0), currency));
    if (shares.some(s => BigInt(s.amountMinor) < BigInt(0)) || shares.reduce((n, s) => n + BigInt(s.amountMinor), BigInt(0)) !== BigInt(value.amountMinor)) throw new Error('自訂分攤總和必須等於支出');
  }
  const rate = input.fx_rate_to_base;
  if (rate != null && (!/^\d+(?:\.\d{1,8})?$/.test(rate) || !Number.isFinite(Number(rate)) || Number(rate) <= 0 || Number(rate) >= 1e10)) throw new Error('匯率必須為正數，最多八位小數');
  if (rate != null && (!input.fx_recorded_at || !Number.isFinite(Date.parse(input.fx_recorded_at)))) throw new Error('匯率日期無效');
  return { ...legacy, currency, amount_minor: value.amountMinor, kind: input.kind ?? 'actual', category: input.category ?? 'other', custom_label: input.custom_label ?? '',
    fx_rate_to_base: rate ?? null, fx_source: rate == null ? 'none' : 'manual', fx_recorded_at: rate == null ? null : input.fx_recorded_at };
}
export function amountStep(currency: Currency) { return currencyExponents[currency] === 0 ? '1' : '0.01'; }

/** Legacy major-unit numeric fields must round-trip without losing a minor unit. */
export function parseExpenseAmount(raw: string, currency: Currency): number {
  const exact = fromDecimal(raw, currency), value = Number(raw);
  if (!Number.isSafeInteger(Number(exact.amountMinor)) || fromDecimal(String(value), currency).amountMinor !== exact.amountMinor) throw new Error('金額超出可精確處理範圍');
  return value;
}
