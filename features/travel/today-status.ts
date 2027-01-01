import { airportCity } from './airports.ts';
import type { ItineraryItem } from '../../lib/types.ts';
import { isTimeZone, tripDay } from '../../lib/domain/time.ts';
import { localDate } from './selection.ts';
import { timeLabel } from './time-label.ts';

type Stop = Pick<ItineraryItem, 'id' | 'day' | 'start_time' | 'end_time' | 'item_type'>;
export type TodayStatus<T> = {
  label: '下一站' | '進行中' | '今天的行程已結束' | '今天還沒排行程' | '時間待定';
  date: string;
  item?: T;
  laterDay?: number;
};
const clock = (value: string | null) => value && /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)
  ? value.length === 5 ? `${value}:00` : value : null;

/** Persisted destination settings win. Legacy fallback is stable over the trip,
 * independent of the current stay, ticket, elapsed flights or browser zone. */
export function fixedItineraryZone(declared: unknown, now: Date, destinations: readonly { start_date: string; end_date: string; timezone: string }[] = [], stays: readonly { id: string; check_in_local: string; tz: string }[] = [], flights: readonly { dep_local: string; arr_tz: string }[] = []) {
  const destination = destinations.findLast(s => isTimeZone(s.timezone) && s.start_date <= localDate(now, s.timezone) && localDate(now, s.timezone) <= s.end_date);
  if (destination) return destination.timezone;
  if (typeof declared === 'string' && isTimeZone(declared)) return declared;
  const stayZone = [...stays].sort((a, b) => a.check_in_local.localeCompare(b.check_in_local) || a.id.localeCompare(b.id))[0]?.tz;
  const arrivalZone = [...flights].sort((a, b) => a.dep_local.localeCompare(b.dep_local))[0]?.arr_tz;
  return [stayZone, arrivalZone].find(zone => zone && isTimeZone(zone)) ?? 'Asia/Taipei';
}

/** One calendar mapping for the today card, links and first day selection. */
export function itineraryTodayDay(startDate: string, zone: string, now: Date, dayZero = false) {
  return tripDay(startDate, localDate(now, zone)) - (dayZero ? 1 : 0);
}

/** Valid links win; outside the trip keep the existing first-day default. */
export function initialItineraryDay(requested: string | null, startDate: string, days: readonly number[], zone: string, now: Date, dayZero = false) {
  if (requested !== null && /^\d+$/.test(requested) && days.includes(Number(requested))) return Number(requested);
  const today = itineraryTodayDay(startDate, zone, now, dayZero);
  return days.includes(today) ? today : days[0];
}

/** Fixed trip zone, calendar day and wall clocks; never reads the browser zone.
 * Windows are [start, end). Without an end, a stop is a point in time.
 * Untimed stops remain pending after timed stops finish. Tickets are separate.
 */
export function todayStatus<T extends Stop>(items: readonly T[], startDate: string, zone: string, now: Date, dayZero = false): TodayStatus<T> {
  const date = localDate(now, zone);
  const day = itineraryTodayDay(startDate, zone, now, dayZero);
  const today = items.filter(item => item.day === day && item.item_type !== 'ticket');
  const base = { date };
  if (!today.length) return { ...base, label: '今天還沒排行程' };
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const time = ['hour', 'minute', 'second'].map(key => parts.find(p => p.type === key)!.value).join(':');
  const timed = today.filter(item => clock(item.start_time)).sort((a, b) => clock(a.start_time)!.localeCompare(clock(b.start_time)!) || a.id.localeCompare(b.id));
  const current = timed.find(item => clock(item.start_time)! <= time && (clock(item.end_time) ?? clock(item.start_time)!) > time);
  if (current) return { ...base, label: '進行中', item: current };
  const next = timed.find(item => clock(item.start_time)! >= time);
  if (next) return { ...base, label: '下一站', item: next };
  const untimed = today.find(item => !clock(item.start_time));
  if (untimed) return { ...base, label: '時間待定', item: untimed };
  const laterDay = items.filter(item => item.day > day && item.item_type !== 'ticket').sort((a, b) => a.day - b.day)[0]?.day;
  return { ...base, label: '今天的行程已結束', laterDay };
}

/** Flight cities come only from airport codes; other supplied clocks are local time. */
export function todayTransportLabel(dep: string, depZone: string, arr: string | null, arrZone: string | null, today: string, airports?: { departure?: string | null; arrival?: string | null }) {
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const prefix = dep.slice(0, 10) === today ? '今天' : dep.slice(0, 10) === tomorrow ? '明天' : timeLabel(dep, null).split(' ')[0];
  const departure = [timeLabel(dep, airports ? null : depZone, false), airports ? airportCity(airports.departure) : ''].filter(Boolean).join(' ');
  const arrival = [timeLabel(arr, airports ? null : arrZone, dep.slice(0, 10) !== arr?.slice(0, 10)), airports ? airportCity(airports.arrival) : ''].filter(Boolean).join(' ');
  return `${prefix} · ${departure} → ${arrival}`.trim();
}
