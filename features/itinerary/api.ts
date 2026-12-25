import { RECYCLE_BIN } from '@/lib/featureFlags';
import { recycleRemove } from '@/features/recycle/api';
import { saveTicketStatus, type TicketStatusInput } from './ticketStatus';
import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { supabase } from '@/lib/supabase/client';

export interface ItineraryPayload {
  day: number;
  start_time: string | null;
  end_time: string | null;
  location: string;
  transport_type: string;
  item_type: string;
  note: string;
  trip_id: string | undefined;
  map_url: string;
  lat?: number | null;       // P5a: 地圖座標
  lng?: number | null;
  place_id?: string | null;
}

export type { TicketStatusInput } from './ticketStatus';

export const itineraryApi = {
  list: (tripId: string) =>
    process.env.NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP === '1' ? supabase.rpc('app_formal_itinerary', {p_trip:tripId}) : supabase.from('trip_itinerary').select('*').eq('trip_id', tripId).order('day').order('start_time'),
  listTicketStatuses: async (ids: string[]) =>
    ids.length === 0 ? { data: [], error: null } :
      await supabase.from('trip_member_ticket_status').select('*').in('itinerary_id', ids),
  listAccommodations: (tripId: string) =>
    supabase.from('trip_accommodations').select('*').eq('trip_id', tripId),
  create: (payload: ItineraryPayload) =>
    supabase.from('trip_itinerary').insert([payload]).select('id'),
  update: (id: string, payload: ItineraryPayload) =>
    supabase.from('trip_itinerary').update(payload).eq('id', id).select('id'),
  remove: (id: string) =>
    RECYCLE_BIN ? recycleRemove('itinerary',id) : supabase.from('trip_itinerary').delete().eq('id', id).select('id'),
  // 營業時間快取寫回（見 useOpeningHours；空陣列＝查過但該地點沒資訊）
  updateOpeningHours: (id: string, opening_hours: { weekdayDescriptions: string[] }) =>
    supabase.from('trip_itinerary').update({ opening_hours }).eq('id', id).select('id'),
  upsertTicketStatus: (status: TicketStatusInput) => {
    const operation = captureSessionOperation();
    return saveTicketStatus({
      list: () => operation.run(() => supabase.from('trip_member_ticket_status').select('id')
        .eq('itinerary_id', status.itinerary_id).eq('member_name', status.member_name)),
      update: ids => operation.run(() => supabase.from('trip_member_ticket_status').update(status).in('id', ids).select('id')),
      insert: () => operation.run(() => supabase.from('trip_member_ticket_status').insert(status).select('id')),
    });
  },
};
