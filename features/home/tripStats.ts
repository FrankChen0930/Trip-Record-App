import { experienceNow } from '../../lib/uiux-clock.ts';
import { fixedItineraryZone } from '../travel/today-status.ts';
import { localDate } from '../travel/selection.ts';

type DatedTrip = { id: string; start_date: string; end_date: string | null; start_timezone?: string | null };
const DAY = 86_400_000;

// 日期字串轉日曆日序號，避免時區與夏令時間造成一天誤差。
function dayNumber(value: string) {
  return Date.parse(`${value.slice(0, 10)}T00:00:00Z`) / DAY;
}

export function localToday() {
  const date = experienceNow();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function getTripStatus(trip: DatedTrip, today: string | Date) {
  // A shared instant lets each trip use its declared clock, even when the
  // browser is still on the preceding date. Calendar-only callers stay stable.
  const date = today instanceof Date ? localDate(today, fixedItineraryZone(trip.start_timezone, today)) : today;
  const now = dayNumber(date);
  const start = dayNumber(trip.start_date);
  const end = trip.end_date ? dayNumber(trip.end_date) : null;
  if (end !== null && now > end) {
    return { type: 'past' as const, label: `${now - end} 天前結束`, currentDay: 0 };
  }
  if (now >= start && (end === null || now <= end)) {
    const currentDay = now - start + 1;
    return { type: 'active' as const, label: `旅行中 Day ${currentDay}`, currentDay };
  }
  return { type: 'upcoming' as const, label: `${start - now} 天後出發`, currentDay: 0 };
}

// 沿用首頁統計：僅計入有起訖日期的旅程，並包含出發與結束日。
export function tripDays(trip: DatedTrip) {
  if (!trip.start_date || !trip.end_date) return 0;
  const days = Math.abs(dayNumber(trip.end_date) - dayNumber(trip.start_date)) + 1;
  return Number.isFinite(days) ? days : 0;
}

export function tripTotals(trips: DatedTrip[]) {
  return { trips: trips.length, days: trips.reduce((sum, trip) => sum + tripDays(trip), 0) };
}

export function pickFeaturedTrip<T extends DatedTrip>(trips: T[], today: string | Date): T | null {
  const active = trips.find(trip => getTripStatus(trip, today).type === 'active');
  if (active) return active;
  const upcoming = trips.filter(trip => getTripStatus(trip, today).type === 'upcoming');
  if (upcoming.length) return upcoming.reduce((a, b) => a.start_date <= b.start_date ? a : b);
  return trips.reduce<T | null>((latest, trip) => !latest || (trip.end_date ?? trip.start_date) > (latest.end_date ?? latest.start_date) ? trip : latest, null);
}

export function postcardRotation(id: string) {
  let hash = 0;
  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return ((hash >>> 0) % 61 - 30) / 10;
}

export function timeGreeting(hour: number) {
  return hour < 12 ? '早安' : hour < 18 ? '午安' : '晚安';
}
