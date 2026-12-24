/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Spec §3.1: objective data only. */
import type { Money, Currency } from './money.ts';
export const placeCategories = ['attraction', 'restaurant', 'cafe', 'shopping', 'lodging', 'entertainment', 'nightlife', 'transport', 'amenity', 'emergency_medical', 'other'] as const;
export type PlaceCategory = typeof placeCategories[number];
export interface PlaceCost { currency: Currency; min?: Money; max?: Money; unit: 'person' | 'item' | 'night' | 'group'; ticket?: Money; extras?: readonly { label: string; amount: Money }[]; paymentMethods?: readonly string[] }
export interface OpeningPeriod { weekday: number; opens: string; closes: string; closesNextDay: boolean }
export interface Place {
  id: string; nameZh?: string; nameLocal?: string; nameEn?: string; branch?: string; category?: PlaceCategory;
  secondaryCategories?: readonly PlaceCategory[]; subcategory?: string; aliases?: readonly string[]; description?: string; coverUrl?: string;
  country?: string; city?: string; district?: string; neighborhood?: string; address?: string;
  lat?: number; lng?: number; nearbyStations?: readonly string[]; timeZone?: string;
  maps?: readonly { platform: string; url: string; platformId?: string }[]; officialBranchId?: string;
  openingPeriods?: readonly OpeningPeriod[]; regularClosures?: readonly string[]; specialClosures?: readonly string[];
  lastEntry?: string; lastOrder?: string; suggestedMinutes?: number; suitableSlots?: readonly string[];
  environment?: 'indoor' | 'outdoor' | 'mixed'; phone?: string; website?: string; reservationRequired?: boolean; reservationUrl?: string;
  cost?: PlaceCost; highlights?: readonly string[]; recommendedItems?: readonly string[]; recommendationReasons?: readonly string[];
  reviewPros?: readonly string[]; reviewCons?: readonly string[]; queueNotes?: string; restrictions?: readonly string[]; suitableFor?: readonly string[];
  ratings?: readonly { platform: string; value: number; scale: number; date: string }[]; sourceIds?: readonly string[]; verificationStatus?: string;
  manualLink?: string;
}
/** These records remain in their own visibility scope, never embedded in shared Place. */
export interface PlaceContext {
  id: string; placeId: string; scope: { type: 'personal' | 'group' | 'trip'; id: string };
  note?: string; recommenderMemberId?: string; listIds: readonly string[]; tags: readonly string[]; priority?: string;
  budget?: Money; voteIds?: readonly string[]; visitIds?: readonly string[]; privateSourceIds?: readonly string[];
}
export function createManualPlace(input: Pick<Place, 'id' | 'nameZh' | 'nameLocal' | 'nameEn' | 'manualLink'>): Place {
  if (!input.id || ![input.nameZh, input.nameLocal, input.nameEn, input.manualLink].some(value => value?.trim())) throw new Error('Name or link required');
  if (input.manualLink) { const url = new URL(input.manualLink); if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid link'); }
  return { ...input };
}
export interface PlaceSnapshot { placeId: string; nameZh?: string; nameLocal?: string; nameEn?: string; address?: string; cost?: PlaceCost; capturedOn: string }
export function snapshotPlace(place: Place, capturedOn: string): PlaceSnapshot {
  return structuredClone({ placeId: place.id, nameZh: place.nameZh, nameLocal: place.nameLocal, nameEn: place.nameEn, address: place.address, cost: place.cost, capturedOn });
}
