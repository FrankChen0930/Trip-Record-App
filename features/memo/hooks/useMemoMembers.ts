import { useTripMembers } from '@/features/members/hooks/useTripMembers';
// Uses the same safe roster as expenses/tickets; no trip_members.trip_id assumption.
export function useMemoMembers(tripId: string | undefined) {
  return useTripMembers(tripId);
}
