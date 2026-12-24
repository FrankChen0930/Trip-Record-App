/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Spec §5 contracts, no document access authorization. */
import { durationMinutes, nights, toEpoch } from './time.ts';
import type { LocalDateTime } from './time.ts';
import type { Money } from './money.ts';
export interface FlightSegment { id: string; airline: string; flightNumber: string; journey: 'outbound' | 'return' | 'multi_leg' | 'connection'; departure: LocalDateTime; arrival: LocalDateTime; departureAirport: string; arrivalAirport: string; departureTerminal?: string; arrivalTerminal?: string; cabin?: string; memberIds: readonly string[]; website?: string; checkInUrl?: string; note?: string }
export interface PrivateFlightDetails { flightId: string; memberId: string; explicitlyGrantedMemberIds: readonly string[]; bookingCode?: string; ticketNumber?: string; seat?: string; cabinBaggage?: string; checkedBaggage?: string; price?: Money; purchasePlatform?: string; checkInStatus?: string; boardingDocumentId?: string }
export interface LodgingStay { id: string; placeId?: string; name: string; address?: string; type?: string; mapUrl?: string; contact?: string; checkIn: LocalDateTime; checkOut: LocalDateTime; memberIds: readonly string[]; breakfast?: boolean; luggageStorage?: string; facilities?: readonly string[]; selfCheckIn?: boolean; publicInstructions?: string }
export interface PrivateLodgingOrder { id: string; stayId: string; bookerMemberId: string; grantedMemberIds: readonly string[]; platform?: string; orderNumber?: string; url?: string; documentIds: readonly string[]; roomTypes: readonly { name: string; count: number; memberIds: readonly string[]; price?: Money }[]; total: Money; paymentEventIds: readonly string[]; freeCancellationUntil?: LocalDateTime; accessInstructions?: string }
export const transportModes = ['walk', 'metro', 'bus', 'taxi', 'ride_hail', 'car', 'motorcycle', 'bicycle', 'airport_express', 'train', 'high_speed_rail', 'coach', 'ferry', 'charter', 'rental', 'unknown'] as const;
export type TransportMode = typeof transportModes[number];
export interface TransportLeg { id: string; mode: TransportMode | 'wait' | 'transfer'; operator?: string; route?: string; service?: string; from?: string; to?: string; departure?: LocalDateTime; arrival?: LocalDateTime; minutes?: number; platform?: string; exit?: string; memberIds: readonly string[]; fare?: Money; purchaseUrl?: string; ticketIds?: readonly string[]; timing: 'timetable' | 'estimate' | 'unknown'; verifiedOn?: string }
export interface TravelOrderStatus { reservation: 'draft' | 'reserved' | 'cancelled'; payment: 'unpaid' | 'partial' | 'paid' | 'refunded'; ticket: 'not_received' | 'received' | 'used' }
export interface PrivateDocument { id: string; category: 'flight' | 'lodging' | 'transport' | 'ticket' | 'experience' | 'restaurant' | 'rental' | 'internet' | 'insurance' | 'other'; ownerMemberId: string; grantedMemberIds: readonly string[]; media: 'pdf' | 'image' | 'qr' | 'barcode' | 'url' | 'app_link' | 'number' | 'text'; useAt?: LocalDateTime; orderId?: string }
export interface PreparationStatus { memberId: string; category: 'flight' | 'lodging' | 'transport' | 'esim' | 'insurance'; ready: boolean }
export interface OfflineChoice { id: string; kind: 'itinerary' | 'address' | 'lodging' | 'flight' | 'transport' | 'ticket' | 'booking_document' | 'note' | 'album'; sensitive: boolean; selected: boolean; bytesEstimate?: number; state: 'not_downloaded' | 'downloaded' | 'failed'; lastSyncedAt?: string; memberId: string; deviceId: string }
export function flightMinutes(segment: FlightSegment): number { return durationMinutes(segment.departure, segment.arrival); }
export function stayNights(stay: LodgingStay): number { return nights(stay.checkIn.date, stay.checkOut.date); }
export function transportSummary(legs: readonly TransportLeg[]) {
  const durations = legs.map(leg => leg.departure && leg.arrival ? durationMinutes(leg.departure, leg.arrival) : leg.minutes);
  if (durations.some(n => n !== undefined && (!Number.isFinite(n) || n < 0))) throw new Error('Invalid duration');
  return { minutes: durations.some(n => n === undefined) ? null : durations.reduce<number>((sum, n) => sum + n!, 0), transfers: legs.filter(l => l.mode === 'transfer').length, verified: legs.every(l => l.timing === 'timetable' && !!l.verifiedOn) };
}
export function offlineDefault(choice: Omit<OfflineChoice, 'selected' | 'state'>): OfflineChoice { return { ...choice, selected: !choice.sensitive && choice.kind !== 'album', state: 'not_downloaded' }; }

/** Report only: a short connection never moves a fixed flight or the itinerary. */
export function connectionHints(departure: LocalDateTime, arrival: LocalDateTime, nextDeparture?: LocalDateTime, minimumMinutes=90): string[] {
  durationMinutes(departure,arrival);
  const hints: string[]=[];
  if (arrival.date!==departure.date) hints.push('跨日抵達');
  if (nextDeparture) {
    const connection=(toEpoch(nextDeparture)-toEpoch(arrival))/60000;
    if (connection<0) hints.push('航段時間重疊');
    else if (connection<minimumMinutes) hints.push(`轉乘僅 ${connection} 分鐘，請確認緩衝時間`);
  }
  return hints;
}
