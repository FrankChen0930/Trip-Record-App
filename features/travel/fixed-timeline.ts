import { bookingSharedItem } from '../travel-mates/booking-links.ts';
import { statuses, type SharedItem, type Snapshot } from '../travel-mates/model.ts';
import type { Flight, Stay } from './types.ts';

export type TimelineSlot = { from: string; to: string; first: boolean; last: boolean };
type FlightFields = Pick<Flight, 'id' | 'flight_no' | 'dep_airport' | 'arr_airport' | 'dep_local' | 'arr_local' | 'dep_tz' | 'arr_tz'>;
type StayFields = Pick<Stay, 'id' | 'name' | 'check_in_local' | 'check_out_local' | 'tz'>;

/** Project only display fields; private source/summary fields never enter timeline rows. */
export function fixedTimelineRows({ tripId, date, flights, stays, refs, shared, participants, slot }: {
  tripId: string; date: string; flights: FlightFields[]; stays: StayFields[];
  refs: { ref_type: string; ref_id: string }[];
  shared: SharedItem[]; participants: Snapshot['participants']; slot?: TimelineSlot;
}) {
  const metadata = (kind: 'flight' | 'lodging', id: string, item?: SharedItem) => ({
    href: `/trip/${tripId}/wallet#${item ? `shared-${item.id}` : `booking-${kind}-${id}`}`,
    assignment: `負責人：${participants.find(p => p.id === item?.assignee)?.nickname ?? '未指派'} · ${item ? statuses[item.status] : '待確認'}`,
  });
  const flightRow = (f: FlightFields, item?: SharedItem) => ({
    id: f.id, flight_no: f.flight_no, dep_airport: f.dep_airport, arr_airport: f.arr_airport,
    dep_local: f.dep_local, arr_local: f.arr_local, dep_tz: f.dep_tz, arr_tz: f.arr_tz,
    title: `固定航班 · ${f.flight_no ?? ''} ${f.dep_airport ?? ''} → ${f.arr_airport ?? ''}`,
    ...metadata('flight', f.id, item),
  });
  const stayRow = (s: StayFields, item?: SharedItem) => ({
    id: s.id, name: s.name, check_in_local: s.check_in_local, check_out_local: s.check_out_local, tz: s.tz,
    title: `固定住宿 · ${s.name}`, ...metadata('lodging', s.id, item),
  });
  const visibleFlights = flights.filter(f => refs.some(r => r.ref_type === 'flight_segment' && r.ref_id === f.id) && f.dep_local.slice(0, 10) <= date && date <= f.arr_local.slice(0, 10));
  const visibleStays = stays.filter(s => refs.some(r => r.ref_type === 'lodging_stay' && r.ref_id === s.id) && s.check_in_local.slice(0, 10) <= date && date < s.check_out_local.slice(0, 10));
  const flightRows = visibleFlights.map(f => flightRow(f, bookingSharedItem(shared, tripId, 'flight', f.id)));
  const stayRows = visibleStays.map(s => stayRow(s, bookingSharedItem(shared, tripId, 'lodging', s.id)));
  // Wallet shows all shared statuses, including cancelled. Match that rule here.
  for (const item of shared.filter(item => item.trip_id === tripId)) {
    const s = item.summary;
    if (item.kind === 'flight' && !visibleFlights.some(f => f.id === item.source_id)) {
      const dep = s.dep_local ?? '', arr = s.arr_local ?? '';
      if (dep && arr && dep.slice(0, 10) <= date && date <= arr.slice(0, 10)) {
        flightRows.push(flightRow({ id: `shared-${item.id}`, flight_no: s.flight_no ?? '', dep_airport: s.dep_airport ?? '', arr_airport: s.arr_airport ?? '', dep_local: dep, arr_local: arr, dep_tz: s.dep_tz ?? '', arr_tz: s.arr_tz ?? '' }, item));
      }
    }
    if (item.kind === 'lodging' && !visibleStays.some(stay => stay.id === item.source_id) && s.check_in <= date && date < s.check_out) {
      stayRows.push(stayRow({ id: `shared-${item.id}`, name: s.name ?? '', check_in_local: s.check_in, check_out_local: s.check_out, tz: '' }, item));
    }
  }
  return {
    flights: flightRows.filter(f => !slot || ((f.dep_local.slice(0, 10) < date ? '00:00' : f.dep_local.slice(11, 16)) >= slot.from && (f.dep_local.slice(0, 10) < date ? '00:00' : f.dep_local.slice(11, 16)) < slot.to)),
    stays: !slot || slot.last ? stayRows : [],
  };
}
