import { fromDecimal, sumByCurrency, currencyExponents, type Currency, type Money } from '../../lib/domain/money.ts';

/** Prices are converted separately before summing, so neither currencies nor decimal fractions mix. */
export function comparisonCosts(
  items: { candidate_id?: string | null }[],
  candidates: { id: string; price?: number | null; price_currency?: string | null }[],
  fallbackCurrency: string,
) {
  const values: Money[] = [];
  let unknown = false;
  for (const item of items) {
    const candidate = candidates.find(c => c.id === item.candidate_id);
    const code = candidate?.price_currency ?? fallbackCurrency;
    if (candidate?.price == null || !Object.hasOwn(currencyExponents, code)) {
      unknown = true;
      continue;
    }
    try {
      values.push(fromDecimal(String(candidate.price), code as Currency));
    } catch {
      unknown = true;
    }
  }
  return {
    unknown,
    totals: sumByCurrency(values).map(value => {
      const exponent = currencyExponents[value.currency];
      const digits = value.amountMinor.padStart(exponent + 1, '0');
      const amount = exponent ? `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}` : digits;
      return { currency: value.currency, amount };
    }),
  };
}
