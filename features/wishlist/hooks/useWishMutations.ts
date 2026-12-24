import { captureSessionOperation, isSessionChangedError } from '@/features/auth/sessionBoundary';
import { useToast } from '@/components/Toast';
import { requireMutationRows } from '@/lib/mutationResult';
import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { wishlistApi, fetchBusinessStatus } from '../api';
import { WISHLIST_KEY } from './useWishPlaces';
import type { WishPlace } from '@/lib/types';

export function useAddWishPlace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (row: Record<string, unknown>) => {
      const operation = captureSessionOperation();
      const result = await operation.run(() => wishlistApi.add(row));
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: WISHLIST_KEY }),
  });
}

export function useUpdateWishPlace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { id: string; data: Record<string, unknown> }) => {
      const operation = captureSessionOperation();
      const result = await operation.run(() => wishlistApi.update(vars.id, vars.data));
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: WISHLIST_KEY }),
  });
}

export function useRemoveWishPlace() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const operation = captureSessionOperation();
      const result = await operation.run(() => wishlistApi.remove(id));
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: WISHLIST_KEY }),
  });
}

// 手動「重新檢查」單一地點的存活狀態
export function useCheckWishStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (p: WishPlace) => {
      const operation = captureSessionOperation();
      if (!p.place_id) throw new Error('此項目尚未定位，無法檢查');
      const status = await operation.run(() => fetchBusinessStatus(p.place_id!));
      const result = await operation.run(() => wishlistApi.update(p.id, {
        business_status: status,
        status_checked_at: new Date().toISOString(),
      }));
      requireMutationRows(result);
      return status;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: WISHLIST_KEY }),
  });
}

const STALE_DAYS = 30;
const STALE_BATCH = 5;

// 進頁面時自動補檢查：挑「超過 30 天沒檢查」的前 5 筆（有 place_id 者），逐筆更新。
// 每次 mount 只跑一輪，額度花費極低（Details 只取 businessStatus）。
export function useStaleStatusCheck(places: WishPlace[] | undefined) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current || !places || places.length === 0) return;
    const cutoff = Date.now() - STALE_DAYS * 24 * 60 * 60 * 1000;
    const stale = places
      .filter((p) => p.place_id && (!p.status_checked_at || new Date(p.status_checked_at).getTime() < cutoff))
      .slice(0, STALE_BATCH);
    if (stale.length === 0) return;
    ran.current = true;

    (async () => {
      const operation = captureSessionOperation();
      let reportedFailure = false;
      for (const p of stale) {
        try {
          const status = await operation.run(() => fetchBusinessStatus(p.place_id as string));
          const result = await operation.run(() => wishlistApi.update(p.id, {
            business_status: status,
            status_checked_at: new Date().toISOString(),
          }));
          requireMutationRows(result);
        } catch (error) {
          if (isSessionChangedError(error)) return;
          if (!reportedFailure) {
            toast('地點狀態更新失敗：' + (error instanceof Error ? error.message : '請確認權限後重試。'), 'error');
            reportedFailure = true;
          }
        }
      }
      queryClient.invalidateQueries({ queryKey: WISHLIST_KEY });
    })();
  }, [places, queryClient, toast]);
}
