import { RECYCLE_BIN } from '@/lib/featureFlags';
import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { setMemoDraft } from '../draft';
import { useEffect, useRef } from 'react';
import { useToast } from '@/components/Toast';
import { getMemoAutosaveQueue } from '../autosaveState';
import { useQueryClient } from '@tanstack/react-query';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { memoApi } from '../api';
import type { TripMemo } from '@/lib/types';

const memosKey = (tripId: string | undefined) => ['memos', tripId];

// 新增備忘錄：成功後把新項目併入快取
export function useAddMemo(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (memo: Partial<TripMemo>) => {
      const operation = captureSessionOperation();
      const { data, error } = await operation.run(() => memoApi.create(memo));
      if (error) throw error;
      return data as TripMemo;
    },
    onSuccess: (created) => {
      queryClient.setQueryData<TripMemo[]>(memosKey(tripId), (old) => [...(old ?? []), created]);
    },
  });
}

// 快取立即更新；只有網路寫入延遲合併，核取操作則立即送出。
export function useUpdateMemo(tripId: string | undefined) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const queue = getMemoAutosaveQueue(queryClient, tripId);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const flush = () => { void queue.flush(); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!queue.hasUnsaved()) return;
      flush();
      event.preventDefault();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', flush);
    return () => {
      mounted.current = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [queue]);

  const mutation = useMutation({
    // 網路流程由佇列負責；離線失敗也要立即通知，不能暫停等待重新連線。
    networkMode: 'always',
    mutationFn: (vars: { id: string; saved: Promise<void>; context: ReturnType<typeof setMemoDraft> }) => vars.saved,
    onError: (error, vars) => {
      const context = vars.context;
      // 舊批次失敗時不可把較新的輸入回復成舊快照。
      if (context?.previous && queue.revisions.get(vars.id) === context.revision) {
        const previousMemo = context.previous.find((memo) => memo.id === vars.id);
        if (previousMemo) {
          queryClient.setQueryData<TripMemo[]>(memosKey(tripId), (old) =>
            old?.map((memo) => memo.id === vars.id ? previousMemo : memo));
        }
      }
      if (!queue.reportedErrors.has(error)) {
        queue.reportedErrors.add(error);
        toast('備忘錄儲存失敗，將重新載入資料', 'error');
        // 查詢會先等其他待存修改完成，再與資料庫同步。
        void queryClient.invalidateQueries({ queryKey: memosKey(tripId) });
      }
    },
  });

  const prepare = (vars: { id: string; updates: Partial<TripMemo>; immediate?: boolean }) => {
    const context = setMemoDraft(queryClient, memosKey(tripId), queue.revisions, vars.id, vars.updates);
    // 佇列也同步入列，讓緊接著的卸載或 refetch 一定能 flush 這次輸入。
    const saved = queue.enqueue(vars.id, vars.updates,
      vars.immediate || vars.updates.is_checked !== undefined || !mounted.current || document.visibilityState === 'hidden');
    // mutation 開始前即可能失敗，先掛處理器避免尚未接手的拒絕；原 Promise 仍交給 onError。
    void saved.catch(() => {});
    return { id: vars.id, context, saved };
  };
  return {
    ...mutation,
    mutate: (vars: { id: string; updates: Partial<TripMemo>; immediate?: boolean }) => mutation.mutate(prepare(vars)),
    mutateAsync: (vars: { id: string; updates: Partial<TripMemo>; immediate?: boolean }) => mutation.mutateAsync(prepare(vars)),
  };
}

export function useDeleteMemo(tripId: string | undefined) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: async (id: string) => {
      const operation = captureSessionOperation();
      // 先完成該筆待存修改，避免刪除後仍有舊寫入在背景執行。
      await operation.run(() => getMemoAutosaveQueue(queryClient, tripId).flush(id));
      const { error } = await operation.run(() => memoApi.remove(id));
      if (error) throw error;
    },
    onMutate: async (id) => {
      const operation = captureSessionOperation();
      await operation.run(() => queryClient.cancelQueries({ queryKey: memosKey(tripId) }));
      const previous = queryClient.getQueryData<TripMemo[]>(memosKey(tripId));
      queryClient.setQueryData<TripMemo[]>(memosKey(tripId), (old) => (old ?? []).filter((m) => m.id !== id));
      return { previous };
    },
    onError: (_error, id, context) => {
      const deleted = context?.previous?.find((memo) => memo.id === id);
      if (deleted) {
        queryClient.setQueryData<TripMemo[]>(memosKey(tripId), (old) => {
          if (old?.some((memo) => memo.id === id)) return old;
          return [...(old ?? []), deleted].sort((a, b) => a.sort_order - b.sort_order);
        });
      }
      toast('刪除備忘錄失敗，請稍後再試', 'error');
    },
    onSettled: () => RECYCLE_BIN ? queryClient.invalidateQueries() : queryClient.invalidateQueries({ queryKey: memosKey(tripId) }),
  });
}
