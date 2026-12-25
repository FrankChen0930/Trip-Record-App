import { updateTripWithVersion } from './updateTrip';
import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { supabase } from '@/lib/supabase/client';

export interface TripPayload {
  name: string;
  start_date: string;
  end_date: string | null;
  cover_url: string | null;
  group_id: string | null;
}

// trips 資料存取。trip 基本資料幾乎每頁都會用到，集中於此。
export const tripsApi = {
  get: (tripId: string) =>
    supabase.from('trips').select('*').eq('id', tripId).single(),

  list: () =>
    supabase.from('trips').select('*').order('start_date', { ascending: false }),

  photoCount: (tripIds: string[]) =>
    supabase.from('trip_photos').select('id', { count: 'exact', head: true }).in('trip_id', tripIds),

  footprints: async (tripIds: string[], from: number, to: number) => {
    const result = await (process.env.NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP === '1'
      ? supabase.rpc('app_formal_itineraries',{p_trips:tripIds}).select('trip_id, lat, lng')
      : supabase.from('trip_itinerary').select('trip_id, lat, lng').in('trip_id', tripIds))
      .not('lat', 'is', null).order('id').range(from, to);
    if (result.data !== null && !Array.isArray(result.data)) throw new Error('行程座標資料格式錯誤');
    return { data: result.data, error: result.error };
  },

  create: (payload: TripPayload) =>
    supabase.from('trips').insert([payload]).select(process.env.NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP === '1' ? 'id,version' : 'id').returns<{ id: string; version?: number }[]>().single(),

  update: (id: string, payload: TripPayload, expectedVersion?: number) =>
    updateTripWithVersion(supabase, id, { ...payload }, expectedVersion, process.env.NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP === '1'),

  remove: (id: string) =>
    supabase.from('trips').delete().eq('id', id).select('id'),

  // 上傳封面到 Supabase Storage，回傳物件路徑
  uploadCover: async (file: File, tripId: string): Promise<string> => {
    const operation = captureSessionOperation();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tripId)) throw new Error('旅程資料無效');
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!ext || !/^(jpg|jpeg|png|gif|webp)$/.test(ext)) throw new Error('不支援的封面格式');
    const filePath = `covers/${tripId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await operation.run(() => supabase.storage.from('trip-covers').upload(filePath, file));
    if (error) throw error;
    return filePath;
  },
};
