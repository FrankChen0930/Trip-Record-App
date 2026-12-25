import { membershipEnabled } from '@/features/management/hooks';
import { membershipsApi } from '@/features/memberships/api';
import { mergeTripSummaries } from '@/features/home/tripVisibility';
import { queryError } from '@/lib/queryError';
import { useQuery } from '@tanstack/react-query';
import { tripsApi } from '../api';
import type { Trip } from '@/lib/types';

// 所有旅程（首頁列表用），queryKey ['trips']。
export function useTrips() {
  return useQuery({
    queryKey: ['trips'],
    queryFn: async (): Promise<Trip[]> => {
      const { data, error, status } = await tripsApi.list();
      if (error) throw queryError(error, status);
      if (!membershipEnabled) return data ?? [];
      const summaries = await membershipsApi.summaries();
      return mergeTripSummaries(data ?? [], summaries);
    },
  });
}
