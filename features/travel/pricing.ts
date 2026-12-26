import { fromDecimal, currencyExponents, type Currency } from '../../lib/domain/money.ts';
export function bookingPrice(amount: string, currency: string): { price_minor: number | null; currency: Currency | null } {
 if (!amount.trim()) return {price_minor:null,currency:null};
 if (!Object.hasOwn(currencyExponents,currency)) throw new Error('請選擇有效幣別');
 let parsed;
 try { parsed=fromDecimal(amount.trim(),currency as Currency); } catch { throw new Error('原幣金額或小數位數不正確'); }
 const minor=Number(parsed.amountMinor);
 if (!Number.isSafeInteger(minor)||minor<0) throw new Error('金額須為有效的非負原幣金額');
 return {price_minor:minor,currency:parsed.currency};
}
export function decimalPrice(minor: number | string | bigint | null | undefined,currency: string | null | undefined): string {
 if(minor==null||!currency||!Object.hasOwn(currencyExponents,currency))return '';
 const exponent=currencyExponents[currency as Currency];
 const raw=String(minor),sign=raw.startsWith('-')?'-':'';
 const digits=(sign?raw.slice(1):raw).padStart(exponent+1,'0');
 return sign+(exponent?`${digits.slice(0,-exponent)}.${digits.slice(-exponent)}`:digits);
}

/** Display formatting only; draft inputs and stored minor-unit values stay unchanged. */
export function displayPrice(minor: number | string | bigint | null | undefined, currency: string | null | undefined): string {
  const value = decimalPrice(minor, currency);
  const [whole, fraction] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction === undefined ? '' : `.${fraction}`);
}
