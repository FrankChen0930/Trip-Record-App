import { travelRefreshOptions } from '@/lib/realtimeConfig';
import { queryError } from '@/lib/queryError';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { tripsApi } from '../api';
import type { Trip } from '@/lib/types';

// 取得單一 trip 基本資料。多頁共用，靠 queryKey ['trip', id] 共享快取，不重複抓。
export function useTrip(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ['trip', tripId],
    enabled: !!tripId,
    ...(process.env.NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP === '1' ? travelRefreshOptions : {}),
    // 從首頁進入時先用既有清單補齊封面，避免路由快照只拍到空白圖片；仍照常重新查詢。
    placeholderData: () => queryClient.getQueryData<Trip[]>(['trips'])?.find(trip => trip.id === tripId),
    queryFn: async (): Promise<Trip | null> => {
      const { data, error, status } = await tripsApi.get(tripId as string);
      if (error) throw queryError(error, status);
      return data;
    },
  });
}
