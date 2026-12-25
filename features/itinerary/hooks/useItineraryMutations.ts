import { RECYCLE_BIN } from '@/lib/featureFlags';
import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { requireMutationRows } from '@/lib/mutationResult';
import { useQueryClient } from '@tanstack/react-query';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { itineraryApi, type ItineraryPayload, type TicketStatusInput } from '../api';

function useInvalidateItinerary(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return () => RECYCLE_BIN ? queryClient.invalidateQueries() : queryClient.invalidateQueries({ queryKey: ['itinerary', tripId] });
}

export function useSaveItinerary(tripId: string | undefined) {
  const invalidate = useInvalidateItinerary(tripId);
  return useMutation({
    mutationFn: async (vars: { id: string | null; payload: ItineraryPayload }) => {
      const operation = captureSessionOperation();
      const result = vars.id
        ? await operation.run(() => itineraryApi.update(vars.id!, vars.payload))
        : await operation.run(() => itineraryApi.create(vars.payload));
      requireMutationRows(result);
    },
    onSuccess: () => invalidate(),
  });
}

export function useDeleteItinerary(tripId: string | undefined) {
  const invalidate = useInvalidateItinerary(tripId);
  return useMutation({
    mutationFn: async (id: string) => {
      const operation = captureSessionOperation();
      const result = await operation.run(() => itineraryApi.remove(id));
      requireMutationRows(result);
    },
    onSuccess: () => invalidate(),
  });
}

export function useUpdateMemberTicket(tripId: string | undefined) {
  const invalidate = useInvalidateItinerary(tripId);
  return useMutation({
    mutationFn: async (status: TicketStatusInput) => {
      const operation = captureSessionOperation();
      const result = await operation.run(() => itineraryApi.upsertTicketStatus(status));
      requireMutationRows(result);
    },
    onSuccess: () => invalidate(),
  });
}
