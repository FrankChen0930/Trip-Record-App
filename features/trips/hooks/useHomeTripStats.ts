'use client';

import { useQuery } from '@tanstack/react-query';
import { tripsApi } from '../api';

export function useTripPhotoCount(tripIds: string[]) {
  const ids = [...tripIds].sort();
  return useQuery({
    queryKey: ['photos', 'home-count', ids],
    enabled: ids.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const { count, error } = await tripsApi.photoCount(ids);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export interface Footprint { trip_id: string; lat: number; lng: number }

export function useTripFootprints(tripIds: string[], enabled: boolean) {
  const ids = [...tripIds].sort();
  return useQuery({
    queryKey: ['itinerary', 'home-footprints', ids],
    enabled: enabled && ids.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Footprint[]> => {
      const points: Footprint[] = [];
      // 分頁讀取，避免旅程多時被 Supabase 預設一千筆上限截斷。
      for (let from = 0; ; from += 1000) {
        const { data, error } = await tripsApi.footprints(ids, from, from + 999);
        if (error) throw error;
        for (const point of data ?? []) {
          if (typeof point.lat === 'number' && typeof point.lng === 'number'
            && Number.isFinite(point.lat) && Number.isFinite(point.lng)
            && Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180) points.push(point);
        }
        if (!data || data.length < 1000) break;
      }
      return points;
    },
  });
}
