import { toEpoch } from '../../lib/domain/time.ts';

export interface BookingStart {
  id: string;
  kind: 'flight' | 'lodging';
  summary: { name?: string; dep_local?: string; dep_tz?: string; check_in?: string };
}
const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function startKey(item: BookingStart): string {
  const local = (item.kind === 'flight' ? item.summary.dep_local : item.summary.check_in)?.trim().replace(' ', 'T');
  if (!local) return '';
  if (item.kind === 'flight' && item.summary.dep_tz) {
    try {
      return new Date(toEpoch({ date: local.slice(0, 10), time: local.slice(11, 19), timeZone: item.summary.dep_tz })).toISOString();
    } catch { /* Unresolved/invalid zones and DST times retain their local ordering. */ }
  }
  // Date-only stays follow same-day departures. Timed stays keep their check-in time.
  // Unzoned values retain lexical local order;
  // use the same fixed-width key as instants so mixed comparisons stay transitive.
  const time = local.slice(11, 19) || (item.kind === 'lodging' ? '23:59:59' : '00:00:00');
  return `${local.slice(0, 10)}T${time.padEnd(8, ':00')}.000Z`;
}

/** Pure client display order; never changes the supplied items or server order. */
export function compareBookingStarts(a: BookingStart, b: BookingStart): number {
  const left = startKey(a), right = startKey(b);
  return (left && right ? compareText(left, right) : left ? -1 : right ? 1 : 0)
    || (a.kind === b.kind ? 0 : a.kind === 'flight' ? -1 : 1)
    || compareText(a.summary.name ?? '', b.summary.name ?? '')
    || compareText(a.id, b.id);
}
