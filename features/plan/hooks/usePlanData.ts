import { travelRefreshOptions } from '@/lib/realtimeConfig';
import { useQuery } from '@tanstack/react-query';
import { planApi } from '../api';
import { resolvePlanBundle, type PlanBundle } from '../data';
export type { PlanBundle } from '../data';

// 規劃看板一次取回：行程 + 住宿 + 備選池。
export function usePlanData(tripId: string | undefined) {
  return useQuery({
    queryKey: ['plan', tripId],
    enabled: !!tripId,
    ...(process.env.NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP === '1' ? travelRefreshOptions : {}),
    queryFn: async (): Promise<PlanBundle> => {
      const [itRes, accRes, blRes] = await Promise.all([
        planApi.listItinerary(tripId as string),
        planApi.listAccommodations(tripId as string),
        planApi.listBucket(tripId as string),
      ]);
      return resolvePlanBundle(itRes, accRes, blRes);
    },
  });
}
