import type { ItineraryItem, TripAccommodation, BucketItem } from '../../lib/types.ts';

export interface PlanBundle {
  itinerary: ItineraryItem[];
  accommodations: TripAccommodation[];
  bucketList: BucketItem[];
}
interface ListResponse<T> { data: T[] | null; error: unknown }

// A bundle is usable only when every source succeeded; partial failures are not empty lists.
export function resolvePlanBundle(
  itinerary: ListResponse<ItineraryItem>,
  accommodations: ListResponse<TripAccommodation>,
  bucketList: ListResponse<BucketItem>,
): PlanBundle {
  for (const result of [itinerary, accommodations, bucketList]) {
    if (result.error) throw result.error;
  }
  return {
    itinerary: itinerary.data ?? [],
    accommodations: accommodations.data ?? [],
    bucketList: bucketList.data ?? [],
  };
}
