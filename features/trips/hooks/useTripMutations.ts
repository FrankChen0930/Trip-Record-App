import { requireMutationRows } from '@/lib/mutationResult';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { tripsApi, type TripPayload } from '../api';

// 新增/編輯旅程。（2026-07-19 起不再自動生成每日 21:00 住宿預設格——住宿改用專屬住宿卡）
export function useSaveTrip() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { id: string | null; payload: TripPayload; coverFile?: File | null; onTripSaved?: (tripId: string) => void }) => {
      const result = vars.id
        ? await tripsApi.update(vars.id, vars.payload)
        : await tripsApi.create(vars.payload);
      requireMutationRows(result);
      const tripId = vars.id ?? (Array.isArray(result.data) ? result.data[0]?.id : result.data?.id);
      if (!tripId) throw new Error('無法確認旅程權限，請重新整理後再試。');
      vars.onTripSaved?.(tripId);
      if (vars.coverFile) {
        try {
          const coverUrl = await tripsApi.uploadCover(vars.coverFile, tripId);
          requireMutationRows(await tripsApi.update(tripId, { ...vars.payload, cover_url: coverUrl }));
        } catch (error) {
          await queryClient.invalidateQueries({ queryKey: ['trips'] });
          throw new Error('旅程已儲存，但封面上傳失敗。請關閉表單並重新編輯該旅程。' + (error instanceof Error ? error.message : ''));
        }
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['trips'] }),
  });
}

export function useDeleteTrip() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const result = await tripsApi.remove(id);
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['trips'] }),
  });
}

export function useUploadCover() {
  return useMutation({
    mutationFn: ({ file, tripId }: { file: File; tripId: string }) => tripsApi.uploadCover(file, tripId),
  });
}
