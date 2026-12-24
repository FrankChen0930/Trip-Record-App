import { requireMutationRows } from '@/lib/mutationResult';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { planApi } from '../api';
import type { BucketItem, ItineraryItem } from '@/lib/types';
import type { PlanBundle } from './usePlanData';

const planKey = (tripId: string | undefined) => ['plan', tripId];

// 拖曳備選項目到時間格：樂觀地把它移進行程、移出備選池，再寫入 DB。
// defaultTransport：旅程主要交通工具（p10，trips.default_transport）
export function useAssignBucket(tripId: string | undefined, defaultTransport = '機車') {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { bucketItem: BucketItem; day: number; time: string }) => {
      const { data: inserted, error: insErr } = await planApi.insertItinerary({
        trip_id: tripId, day: vars.day, start_time: vars.time, location: vars.bucketItem.title,
        transport_type: defaultTransport, item_type: 'activity',
        note: vars.bucketItem.note || null, map_url: vars.bucketItem.link || null,
        // 備選池項目若已定位，座標一併帶進行程（P5a）
        lat: vars.bucketItem.lat ?? null, lng: vars.bucketItem.lng ?? null,
        place_id: vars.bucketItem.place_id ?? null,
      });
      requireMutationRows({ data: inserted, error: insErr });
      try {
        const result = await planApi.removeBucket(vars.bucketItem.id);
        requireMutationRows(result);
      } catch (error) {
        try {
          const result = await planApi.removeItinerary(inserted!.id);
          requireMutationRows(result);
        } catch (rollbackError) {
          console.warn('指派行程補償刪除失敗', rollbackError);
        }
        throw error;
      }
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: planKey(tripId) });
      const previous = queryClient.getQueryData<PlanBundle>(planKey(tripId));
      queryClient.setQueryData<PlanBundle>(planKey(tripId), (old) => {
        if (!old) return old;
        const tempItem: ItineraryItem = {
          id: `temp-${Date.now()}`, trip_id: tripId as string, day: vars.day, start_time: vars.time,
          end_time: null, location: vars.bucketItem.title, transport_type: defaultTransport, item_type: 'activity',
          note: vars.bucketItem.note ?? null, map_url: vars.bucketItem.link ?? null,
          lat: vars.bucketItem.lat ?? null, lng: vars.bucketItem.lng ?? null,
          place_id: vars.bucketItem.place_id ?? null,
        };
        return {
          ...old,
          itinerary: [...old.itinerary, tempItem],
          bucketList: old.bucketList.filter((b) => b.id !== vars.bucketItem.id),
        };
      });
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(planKey(tripId), context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: planKey(tripId) }),
  });
}

export function useInsertItinerary(tripId: string | undefined, defaultTransport = '機車') {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { day: number; time: string; title: string }) => {
      const result = await planApi.insertItinerary({
        trip_id: tripId, day: vars.day, start_time: vars.time, location: vars.title,
        item_type: 'activity', transport_type: defaultTransport,
      });
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: planKey(tripId) }),
  });
}

// p10：設定旅程主要交通工具（可選擇同時套用到現有全部行程卡）
export function useSetDefaultTransport(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { transport: string; applyToExisting: boolean }) => {
      const result = await planApi.setTripDefaultTransport(tripId, vars.transport);
      requireMutationRows(result);
      if (vars.applyToExisting) {
        const { error } = await planApi.updateAllItineraryTransport(tripId, vars.transport);
        if (error) throw new Error(error.message);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip', tripId] });
      queryClient.invalidateQueries({ queryKey: planKey(tripId) });
      queryClient.invalidateQueries({ queryKey: ['itinerary', tripId] });
    },
  });
}

// P5d: 行程卡拖到另一個時間格 → 改天/改時間（樂觀更新）
export function useMoveItinerary(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { id: string; day: number; time: string }) => {
      const result = await planApi.updateItinerary(vars.id, { day: vars.day, start_time: vars.time });
      requireMutationRows(result);
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: planKey(tripId) });
      const previous = queryClient.getQueryData<PlanBundle>(planKey(tripId));
      queryClient.setQueryData<PlanBundle>(planKey(tripId), (old) => {
        if (!old) return old;
        return {
          ...old,
          itinerary: old.itinerary.map((i) =>
            i.id === vars.id ? { ...i, day: vars.day, start_time: vars.time } : i
          ),
        };
      });
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(planKey(tripId), context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: planKey(tripId) }),
  });
}

// P5d: 行程卡拖回備選池 → 退回備選（保留名稱/備註/連結/座標），與 useAssignBucket 互為鏡像
export function useUnassignItinerary(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (item: ItineraryItem) => {
      // map_url 若是多景點 JSON 陣列就不帶回（備選池 link 是單一網址）
      const link = item.map_url && !item.map_url.startsWith('[') ? item.map_url : null;
      const { data: inserted, error: insErr } = await planApi.addBucket({
        trip_id: tripId, category: 'attraction', title: item.location,
        note: item.note ?? null, link,
        lat: item.lat ?? null, lng: item.lng ?? null, place_id: item.place_id ?? null,
      });
      requireMutationRows({ data: inserted, error: insErr });
      try {
        const result = await planApi.removeItinerary(item.id);
        requireMutationRows(result);
      } catch (error) {
        try {
          const result = await planApi.removeBucket(inserted!.id);
          requireMutationRows(result);
        } catch (rollbackError) {
          console.warn('退回備選補償刪除失敗', rollbackError);
        }
        throw error;
      }
    },
    onMutate: async (item) => {
      await queryClient.cancelQueries({ queryKey: planKey(tripId) });
      const previous = queryClient.getQueryData<PlanBundle>(planKey(tripId));
      queryClient.setQueryData<PlanBundle>(planKey(tripId), (old) => {
        if (!old) return old;
        const tempBucket: BucketItem = {
          id: `temp-${Date.now()}`, trip_id: tripId as string, category: 'attraction',
          title: item.location, note: item.note ?? undefined,
          link: item.map_url && !item.map_url.startsWith('[') ? item.map_url : undefined,
          lat: item.lat ?? null, lng: item.lng ?? null, place_id: item.place_id ?? null,
          created_at: new Date().toISOString(),
        };
        return {
          ...old,
          itinerary: old.itinerary.filter((i) => i.id !== item.id),
          bucketList: [tempBucket, ...old.bucketList],
        };
      });
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(planKey(tripId), context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: planKey(tripId) }),
  });
}

// P5d: 行程卡點擊編輯
export function useUpdateItineraryItem(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { id: string; data: Record<string, unknown> }) => {
      const result = await planApi.updateItinerary(vars.id, vars.data);
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: planKey(tripId) }),
  });
}

// P5d: 備選池卡片編輯 / 刪除
export function useUpdateBucketItem(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { id: string; data: Record<string, unknown> }) => {
      const result = await planApi.updateBucket(vars.id, vars.data);
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: planKey(tripId) }),
  });
}

export function useRemoveBucketItem(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const result = await planApi.removeBucket(id);
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: planKey(tripId) }),
  });
}

export function useRemoveItinerary(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const result = await planApi.removeItinerary(id);
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: planKey(tripId) }),
  });
}

export function useAddBucket(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (row: Parameters<typeof planApi.addBucket>[0]) => {
      const result = await planApi.addBucket(row);
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: planKey(tripId) }),
  });
}

// 從地圖/建議加入備選池：帶完整地點資訊（P5b）
export interface BucketPlaceInput {
  lat: number;
  lng: number;
  place_id: string;
  address: string | null;
  rating: number | null;
}

export function useAddBucketPlace(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { category: string; title: string } & BucketPlaceInput) => {
      const result = await planApi.addBucket({ trip_id: tripId, ...vars });
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: planKey(tripId) }),
  });
}

// 既有備選池項目補定位（例：台南備選池的舊資料）
export function useUpdateBucketPlace(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { id: string } & BucketPlaceInput) => {
      const { id, ...data } = vars;
      const result = await planApi.updateBucket(id, data);
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: planKey(tripId) }),
  });
}

export function useSaveAccommodation(tripId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { id: string | null; day: number; name: string; mapUrl: string; bookingUrl: string; checkIn: string; checkOut: string; note: string }) => {
      const fields = {
        name: vars.name, map_url: vars.mapUrl, booking_url: vars.bookingUrl,
        check_in: vars.checkIn || null, check_out: vars.checkOut || null, note: vars.note || null,
      };
      if (vars.id) {
        const result = await planApi.updateAccommodation(vars.id, fields);
        requireMutationRows(result);
      } else {
        const result = await planApi.insertAccommodation({ trip_id: tripId, day: vars.day, ...fields });
        requireMutationRows(result);
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: planKey(tripId) }),
  });
}
