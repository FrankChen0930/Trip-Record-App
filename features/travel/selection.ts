import { toEpoch, isTimeZone, tripDay, type LocalDateTime } from '../../lib/domain/time.ts';
export { connectionHints as segmentHints } from '../../lib/domain/travel.ts';
import type { Stay, Wallet } from './types.ts';
export function localDate(now: Date, timeZone: string): string {
  if (!isTimeZone(timeZone) || !Number.isFinite(now.getTime())) throw new Error('Invalid date or timezone');
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  return ['year','month','day'].map(key => parts.find(p => p.type === key)!.value).join('-');
}
export function localTime(value: string, timeZone: string): LocalDateTime {
  return { date: value.slice(0,10), time: value.slice(11,19).length === 8 ? value.slice(11,19) : value.slice(11,16), timeZone };
}
export function instant(value: string, tz: string) { return toEpoch(localTime(value,tz)); }
/** Each item's own local date defines today, independent of the device timezone. */
export function todayWallet(items: readonly Wallet[], holders: readonly { wallet_item_id: string; member_id: string }[], memberId: string, now: Date) {
  return items.filter(item => item.reservation_status !== 'cancelled' && item.ticket_status !== 'used' && item.use_local && item.tz &&
    holders.some(h => h.wallet_item_id === item.id && h.member_id === memberId) && item.use_local.slice(0,10) === localDate(now,item.tz))
    .sort((a,b) => instant(a.use_local!,a.tz!) - instant(b.use_local!,b.tz!) || a.id.localeCompare(b.id));
}
export function tonightStays(stays: readonly Stay[], now: Date) {
  return stays.filter(s => { const date=localDate(now,s.tz); return s.check_in_local.slice(0,10)<=date && date<s.check_out_local.slice(0,10); });
}
/** Shared Day 0 changes display numbering; untimed items keep their time unknown. */
export function nextItinerary<T extends {id:string;day:number;start_time:string|null}>(items: readonly T[], startDate: string, tz: string, now: Date, dayZero=false): T | undefined {
  const date=localDate(now,tz),day=tripDay(startDate,date)-(dayZero?1:0);
  return items.filter(item=>item.day===day && (!item.start_time||instant(`${date}T${item.start_time}`,tz)>=now.getTime()))
    .sort((a,b)=>(a.start_time??'99').localeCompare(b.start_time??'99')||a.id.localeCompare(b.id))[0];
}
export function safeTravelUrl(value: string | null) {
  if (!value) return null;
  try { const url=new URL(value); return ['https:','http:'].includes(url.protocol) ? url.href : null; } catch { return null; }
}

/** Calendar buckets use each ticket's zone; unknown dates stay in the upcoming list. */
export function groupWallet(items: readonly Wallet[], now: Date) {
  const groups = [
    { label: '今天', items: [] as Wallet[] },
    { label: '之後', items: [] as Wallet[] },
    { label: '已過', items: [] as Wallet[] },
  ];
  for (const item of items) {
    const date = item.use_local?.slice(0, 10);
    const today = item.tz ? localDate(now, item.tz) : null;
    const index = !date || !today ? 1 : date === today ? 0 : date > today ? 1 : 2;
    groups[index].items.push(item);
  }
  return groups;
}
