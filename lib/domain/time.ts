/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Spec §4.3, §5. */
export function isLocalDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function isTimeZone(value: string): boolean {
  if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+.\-]+)*$/.test(value)) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; } catch { return false; }
}
export interface LocalDateTime { date: string; time: string; timeZone: string }
function wallEpoch(value: LocalDateTime): number {
  if (!isLocalDate(value.date) || !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value.time) || !isTimeZone(value.timeZone)) throw new Error('Invalid local datetime');
  return Date.parse(`${value.date}T${value.time.length === 5 ? value.time + ':00' : value.time}Z`);
}
function renderedEpoch(epoch: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(epoch);
  const get = (key: string) => parts.find(p => p.type === key)!.value;
  return Date.parse(`${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}Z`);
}
/** Reject DST gaps and folds; a caller must resolve ambiguous times explicitly. */
export function toEpoch(value: LocalDateTime): number {
  const wall = wallEpoch(value);
  const offsets = new Set([-48, -24, 0, 24, 48].map(h => { const instant = wall + h * 3600000; return renderedEpoch(instant, value.timeZone) - instant; }));
  const matches = [...offsets].map(offset => wall - offset).filter(epoch => renderedEpoch(epoch, value.timeZone) === wall);
  if (matches.length !== 1) throw new Error('Nonexistent or ambiguous local datetime');
  return matches[0];
}
export function durationMinutes(departure: LocalDateTime, arrival: LocalDateTime): number {
  const duration = (toEpoch(arrival) - toEpoch(departure)) / 60000;
  if (duration < 0) throw new Error('Arrival precedes departure');
  return duration;
}
export function dateDifference(from: string, to: string): number {
  if (!isLocalDate(from) || !isLocalDate(to)) throw new Error('Invalid local date');
  return (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000;
}
/** Start = Day 1; preceding date = Day 0; earlier dates retain negative indices. */
export function tripDay(startDate: string, date: string): number { return dateDifference(startDate, date) + 1; }
export function nights(checkIn: string, checkOut: string): number {
  const count = dateDifference(checkIn, checkOut);
  if (count < 0) throw new Error('Checkout precedes checkin');
  return count;
}
export interface SortableTime { id: string; date: string; start?: LocalDateTime }
/** Timed items sort by instant; untimed items form a separate date-ordered tail. */
export function sortTimeline<T extends SortableTime>(items: readonly T[]): T[] {
  for (const item of items) if (!isLocalDate(item.date)) throw new Error('Invalid item date');
  return [...items].sort((a, b) => {
    const order = a.start && b.start ? toEpoch(a.start) - toEpoch(b.start) : a.start ? -1 : b.start ? 1 : dateDifference(b.date, a.date);
    return order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
}
