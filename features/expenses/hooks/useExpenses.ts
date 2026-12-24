import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import { canOpenRealtime, travelRefreshOptions } from '@/lib/realtimeConfig';
import { useSessionStore } from '@/stores/session';
import { expensesApi } from '../api';
import type { Expense } from '@/lib/types';

// 取得某趟旅程的支出，可見時每 20 秒更新；回到前景立即重抓。
export function useExpenses(tripId: string | undefined) {
  const queryClient = useQueryClient();
  const memberId = useSessionStore(state => state.member?.id);

  const query = useQuery({
    queryKey: ['expenses', tripId],
    enabled: !!tripId && !!memberId,
    ...travelRefreshOptions,
    queryFn: async (): Promise<Expense[]> => {
      const { data, error } = await expensesApi.list(tripId as string);
      if (error) throw error;
      return data ?? [];
    },
  });

  useEffect(() => {
    if (!canOpenRealtime(memberId, tripId)) return;
    const channel = supabase
      .channel(`exp-${tripId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_expenses', filter: `trip_id=eq.${tripId}` },
        () => queryClient.invalidateQueries({ queryKey: ['expenses', tripId] }))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [tripId, memberId, queryClient]);

  return query;
}
