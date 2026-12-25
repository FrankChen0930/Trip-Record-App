import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import { canOpenRealtime, travelRefreshOptions } from '@/lib/realtimeConfig';
import { useSessionStore } from '@/stores/session';
import { itineraryApi } from '../api';
import type { ItineraryItem, TripAccommodation } from '@/lib/types';

export interface ItineraryBundle {
  items: ItineraryItem[];
  accommodations: TripAccommodation[];
}

// 一次取回行程 + 取票狀態 + 住宿，並把取票狀態併進每筆行程。可見時每 20 秒更新。
export function useItinerary(tripId: string | undefined) {
  const queryClient = useQueryClient();
  const memberId = useSessionStore(state => state.member?.id);

  const query = useQuery({
    queryKey: ['itinerary', tripId],
    enabled: !!tripId && !!memberId,
    ...travelRefreshOptions,
    queryFn: async (): Promise<ItineraryBundle> => {
      const itinRes = await itineraryApi.list(tripId as string);
      if (itinRes.error) throw itinRes.error;
      const [statusRes, accRes] = await Promise.all([
        itineraryApi.listTicketStatuses((itinRes.data ?? []).map((item: ItineraryItem) => item.id)),
        itineraryApi.listAccommodations(tripId as string),
      ]);
      if (statusRes.error) throw statusRes.error;
      if (accRes.error) throw accRes.error;
      const statuses = statusRes.data ?? [];
      const items: ItineraryItem[] = (itinRes.data ?? []).map((item: ItineraryItem) => ({
        ...item,
        member_statuses: statuses.filter((s) => s.itinerary_id === item.id),
      }));
      return { items, accommodations: accRes.data ?? [] };
    },
  });

  useEffect(() => {
    if (!canOpenRealtime(memberId, tripId)) return;
    const channel = supabase
      .channel(`trip-realtime-${tripId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_itinerary', filter: `trip_id=eq.${tripId}` },
        () => queryClient.invalidateQueries({ queryKey: ['itinerary', tripId] }))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_member_ticket_status' },
        (payload) => {
          const cached = queryClient.getQueryData<ItineraryBundle>(['itinerary', tripId]);
          const ids = [payload.new, payload.old].flatMap((row) =>
            'itinerary_id' in row && typeof row.itinerary_id === 'string' ? [row.itinerary_id] : []);
          // DELETE 的舊資料可能只有主鍵；無法判斷歸屬時保守重抓。
          if (!cached || ids.length === 0 || cached.items.some((item) => ids.includes(item.id))) {
            void queryClient.invalidateQueries({ queryKey: ['itinerary', tripId] });
          }
        })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [tripId, memberId, queryClient]);

  return query;
}
