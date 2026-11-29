import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getMemoAutosaveQueue } from '../autosaveState';
import { memoApi } from '../api';
import type { TripMemo } from '@/lib/types';

export function useMemos(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ['memos', tripId],
    enabled: !!tripId,
    queryFn: async ({ signal }): Promise<TripMemo[]> => {
      // 重抓前先存妥全部草稿，避免刪除別筆或切回頁面時讀回舊文字。
      await getMemoAutosaveQueue(queryClient, tripId).flush();
      signal.throwIfAborted();
      const { data, error } = await memoApi.list(tripId as string, signal);
      if (error) throw error;
      return data ?? [];
    },
  });
}
