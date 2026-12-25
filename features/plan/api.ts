import { RECYCLE_BIN } from '@/lib/featureFlags';
import { recycleRemove } from '@/features/recycle/api';
import { updateTripWithVersion } from '@/features/trips/updateTrip';
import { supabase } from '@/lib/supabase/client';

export interface AccommodationFields {
  name: string;
  map_url: string;
  booking_url: string;
  check_in: string | null;   // "15:00" 或 null
  check_out: string | null;
  note: string | null;
}

export const planApi = {
  listItinerary: (tripId: string) =>
    process.env.NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP === '1' ? supabase.rpc('app_formal_itinerary', {p_trip:tripId}) : supabase.from('trip_itinerary').select('*').eq('trip_id', tripId).order('start_time'),
  listAccommodations: (tripId: string) =>
    supabase.from('trip_accommodations').select('*').eq('trip_id', tripId),
  listBucket: (tripId: string) =>
    supabase.from('trip_bucket_list').select('*').eq('trip_id', tripId).order('created_at', { ascending: false }),

  placeCandidate: (tripId: string | undefined, candidateId: string, day: number, time: string, version: number | undefined) =>
    supabase.rpc('app_pretrip_write', { p_trip: tripId, p_action: 'place', p_data: { candidateId, day, time }, p_expected_version: version }),

  insertItinerary: (row: Record<string, unknown>) =>
    supabase.from('trip_itinerary').insert([row]).select('id').single(),
  updateItinerary: (id: string, data: Record<string, unknown>) =>
    supabase.from('trip_itinerary').update(data).eq('id', id).select('id'),
  removeItinerary: (id: string) =>
    RECYCLE_BIN ? recycleRemove('itinerary',id) : supabase.from('trip_itinerary').delete().eq('id', id).select('id'),

  addBucket: (row: {
    trip_id: string | undefined; category: string; title: string;
    note?: string | null; link?: string | null; price?: number | null;
    lat?: number | null; lng?: number | null; place_id?: string | null; address?: string | null; rating?: number | null;
  }) =>
    supabase.from('trip_bucket_list').insert([row]).select('id').single(),
  updateBucket: (id: string, data: Record<string, unknown>) =>
    supabase.from('trip_bucket_list').update(data).eq('id', id).select('id'),
  removeBucket: (id: string) =>
    RECYCLE_BIN ? recycleRemove('candidate',id) : supabase.from('trip_bucket_list').delete().eq('id', id).select('id'),

  // p10：旅程主要交通工具
  setTripDefaultTransport: (tripId: string | undefined, transport: string, expectedVersion?: number) =>
    updateTripWithVersion(supabase, tripId as string, { default_transport: transport }, expectedVersion, process.env.NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP === '1'),
  updateAllItineraryTransport: (tripId: string | undefined, transport: string) =>
    process.env.NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP === '1'
      ? supabase.rpc('app_update_formal_transport',{p_trip:tripId,p_transport:transport})
      : supabase.from('trip_itinerary').update({ transport_type: transport }).eq('trip_id', tripId as string).select('id'),

  insertAccommodation: (row: AccommodationFields & { trip_id: string | undefined; day: number }) =>
    supabase.from('trip_accommodations').insert([row]).select('id'),
  updateAccommodation: (id: string, data: AccommodationFields) =>
    supabase.from('trip_accommodations').update(data).eq('id', id).select('id'),
};
