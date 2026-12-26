import { TodayCard } from '@/features/travel/TodayCard';
import { useItinerary } from '@/features/itinerary/hooks/useItinerary';
import type { Trip } from '@/lib/types';

// Use the same authorized formal-plan query and cache as the trip page.
export function HomeTodayCard({ trip }: { trip: Trip }) {
  const itinerary = useItinerary(trip.id);
  return <TodayCard trip={trip} items={itinerary.data?.items ?? []} home
    itemsState={itinerary.isPending ? 'loading' : itinerary.isError ? 'error' : 'ready'} />;
}
