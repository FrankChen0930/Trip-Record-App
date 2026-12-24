/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Spec §4.2. */
// @ts-expect-error TS5097: Node type-stripping requires explicit .ts imports.
import { isLocalDate } from './time.ts';
export const currencyExponents = { KRW: 0, TWD: 2, JPY: 0, USD: 2, EUR: 2 } as const;
export type Currency = keyof typeof currencyExponents;
export interface Money { amountMinor: string; currency: Currency }
const zero = BigInt(0);
const one = BigInt(1);
export function money(amountMinor: string | number, currency: Currency): Money {
  if (!Object.hasOwn(currencyExponents, currency) || (typeof amountMinor === 'number' && !Number.isSafeInteger(amountMinor)) || !/^-?\d+$/.test(String(amountMinor))) throw new Error('Invalid minor units or currency');
  return { amountMinor: BigInt(amountMinor).toString(), currency };
}
export function fromDecimal(amount: string, currency: Currency): Money {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(amount);
  const exponent = currencyExponents[currency];
  if (!match || (match[3]?.length ?? 0) > exponent) throw new Error('Invalid decimal precision');
  return money(`${match[1]}${match[2]}${(match[3] ?? '').padEnd(exponent, '0')}`, currency);
}
function same(a: Money, b: Money) { if (a.currency !== b.currency) throw new Error('Currency mismatch'); }
export function add(a: Money, b: Money): Money { same(a, b); return money((BigInt(a.amountMinor) + BigInt(b.amountMinor)).toString(), a.currency); }
export function subtract(a: Money, b: Money): Money { same(a, b); return money((BigInt(a.amountMinor) - BigInt(b.amountMinor)).toString(), a.currency); }
export function sumByCurrency(values: readonly Money[]): Money[] {
  const totals = new Map<Currency, Money>();
  for (const value of values) totals.set(value.currency, add(totals.get(value.currency) ?? money(0, value.currency), value));
  return [...totals.values()].sort((a, b) => a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : 0);
}
export type Rounding = 'half_away_from_zero' | 'toward_zero' | 'floor' | 'ceil';
export interface FxSnapshot { rate: string; direction: { from: Currency; to: Currency }; date: string; source: string; rounding: Rounding }
function rational(value: string): [bigint, bigint] {
  if (!/^\d+(?:\.\d+)?$/.test(value)) throw new Error('Invalid rate');
  const [whole, fraction = ''] = value.split('.');
  return [BigInt(whole + fraction), BigInt(10) ** BigInt(fraction.length)];
}
function round(n: bigint, d: bigint, rule: Rounding): bigint {
  const q = n / d, r = n % d;
  if (r === zero) return q;
  if (rule === 'floor') return n < zero ? q - one : q;
  if (rule === 'ceil') return n > zero ? q + one : q;
  if (rule === 'half_away_from_zero' && (r < zero ? -r : r) * BigInt(2) >= d) return q + (n < zero ? -one : one);
  return q;
}
export function convert(value: Money, snapshot: FxSnapshot): { money: Money; snapshot: FxSnapshot } {
  if (value.currency !== snapshot.direction.from || !isLocalDate(snapshot.date) || !snapshot.source.trim()) throw new Error('Invalid FX snapshot');
  if (!['half_away_from_zero', 'toward_zero', 'floor', 'ceil'].includes(snapshot.rounding)) throw new Error('Invalid rounding rule');
  const [n, d] = rational(snapshot.rate);
  if (n === zero) throw new Error('Rate must be positive');
  const numerator = BigInt(value.amountMinor) * n * BigInt(10) ** BigInt(currencyExponents[snapshot.direction.to]);
  const denominator = d * BigInt(10) ** BigInt(currencyExponents[value.currency]);
  return { money: money(round(numerator, denominator, snapshot.rounding).toString(), snapshot.direction.to), snapshot: { ...snapshot, direction: { ...snapshot.direction } } };
}
export interface Share { memberId: string; weight: string | number }
/** Decimal weights (strings recommended); zero weights preserved. Tied remainders use UTF-16 lexical member ID order. */
export function allocate(total: Money, shares: readonly Share[]): { memberId: string; money: Money }[] {
  if (!shares.length || new Set(shares.map(s => s.memberId)).size !== shares.length || shares.some(s => !s.memberId || (typeof s.weight === 'number' && (!Number.isFinite(s.weight) || s.weight < 0)) || !/^\d+(?:\.\d+)?$/.test(String(s.weight)))) throw new Error('Invalid shares');
  const ratios = shares.map(s => rational(String(s.weight)));
  const denominator = ratios.reduce((max, [, d]) => d > max ? d : max, one);
  const weights = ratios.map(([n, d]) => n * (denominator / d));
  const weight = weights.reduce((n, w) => n + w, zero);
  if (weight === zero) throw new Error('At least one positive weight required');
  const raw = BigInt(total.amountMinor), sign = raw < zero ? -one : one, amount = raw * sign;
  const rows = shares.map((s, i) => ({ memberId: s.memberId, amount: amount * weights[i] / weight, remainder: amount * weights[i] % weight }));
  let left = amount - rows.reduce((n, s) => n + s.amount, zero);
  for (const row of [...rows].sort((a, b) => a.remainder === b.remainder ? (a.memberId < b.memberId ? -1 : 1) : a.remainder > b.remainder ? -1 : 1)) {
    if (left === zero) break;
    row.amount += one; left -= one;
  }
  return rows.map(s => ({ memberId: s.memberId, money: money((s.amount * sign).toString(), total.currency) }));
}
export function splitEqual(total: Money, memberIds: readonly string[]) { return allocate(total, memberIds.map(memberId => ({ memberId, weight: 1 }))); }
export function multiply(value: Money, quantity: number): Money {
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error('Invalid quantity');
  return money((BigInt(value.amountMinor) * BigInt(quantity)).toString(), value.currency);
}
