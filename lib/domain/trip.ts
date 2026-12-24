/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Spec §4.1. */
import type { Currency, Money } from './money.ts';
import type { TransportMode } from './travel.ts';
export interface DestinationSegment { id: string; country: string; city: string; language?: string; currency: Currency; timeZone: string; startDate?: string; endDate?: string; mapPlatform?: 'naver' | 'kakao' | 'google' | 'other'; preferredTransport?: readonly TransportMode[] }
export interface TravelPreferences { pace?: 'slow' | 'balanced' | 'busy'; departAfter?: string; returnBefore?: string; dailyPlaceCount?: number; walkingMinutes?: number; transport?: readonly TransportMode[]; queueMinutes?: number; dietaryNeeds?: readonly string[]; shopping?: boolean; dailyBudget?: Money; allowSubgroups?: boolean; freeMinutes?: number; rainBackup?: boolean }
export interface TripDefinition { id: string; name: string; startDate: string; endDate: string; coverUrl?: string; introduction?: string; groupId: string; organizerMemberId: string; participantIds: readonly string[]; visibility: 'private' | 'limited' | 'group_shared'; destinations: readonly DestinationSegment[]; settlementCurrency: Currency; preferences?: TravelPreferences }
/** Explicit current instructions > trip override > separately authorized personal defaults. */
export function resolvePreferences(current: TravelPreferences, trip: TravelPreferences, personal: TravelPreferences | undefined, canReadPersonal: boolean): TravelPreferences {
  const result: TravelPreferences = {};
  for (const layer of [canReadPersonal ? personal : undefined, trip, current]) {
    for (const [key, value] of Object.entries(layer ?? {})) if (value !== undefined) Object.assign(result, { [key]: structuredClone(value) });
  }
  return result;
}
