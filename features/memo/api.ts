import { RECYCLE_BIN } from '@/lib/featureFlags';
import { recycleRemove } from '@/features/recycle/api';
import { supabase } from '@/lib/supabase/client';
import type { TripMemo } from '@/lib/types';

export const memoApi = {
  list: (tripId: string, signal: AbortSignal) =>
    supabase.from('trip_memos').select('*').eq('trip_id', tripId)
      .order('sort_order', { ascending: true }).abortSignal(signal),
  create: (memo: Partial<TripMemo>) =>
    supabase.from('trip_memos').insert([memo]).select().single(),
  update: (id: string, updates: Partial<TripMemo>, signal?: AbortSignal) => {
    const query = supabase.from('trip_memos').update(updates).eq('id', id);
    return signal ? query.abortSignal(signal) : query;
  },
  remove: (id: string) =>
    RECYCLE_BIN ? recycleRemove('memo',id) : supabase.from('trip_memos').delete().eq('id', id),
};
