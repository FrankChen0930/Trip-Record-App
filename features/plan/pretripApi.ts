import { DESTINATIONS } from '@/lib/featureFlags';
import { supabase } from '@/lib/supabase/client';
import type { BucketItem, ItineraryItem } from '@/lib/types';
import type { Vote } from './pretrip';
export const pretripEnabled = process.env.NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP === '1';
export interface PretripBundle {
 plans: { id: string; name: string }[]; votes: Vote[];
 items: ItineraryItem[]; candidates: BucketItem[];
 notes: { candidate_id: string; note: string | null; source_url: string | null }[];
 lists: {id: string; name: string}[]; links: {list_id: string; candidate_id: string}[];
 eligible: { member_id: string; nickname: string }[];
}
export const pretripApi = {
 async list(tripId: string): Promise<PretripBundle> {
  const tables = ['trip_plans','candidate_votes','trip_itinerary','trip_bucket_list','candidate_private_notes','candidate_lists','candidate_list_items'];
  const results = await Promise.all(tables.map(table => table === 'trip_itinerary' ? supabase.rpc('app_pretrip_items',{p_trip:tripId}) : supabase.from(table).select('*').eq('trip_id',tripId)));
  for (const result of results) if (result.error) throw result.error;
  const members = await supabase.rpc('app_pretrip_voters',{p_trip:tripId});
  if (members.error) throw members.error;
  return { plans: results[0].data!, votes: results[1].data!, items: results[2].data!, candidates: results[3].data!, notes: results[4].data!, lists:results[5].data!, links:results[6].data!, eligible:members.data };
 },
 async write(tripId: string, action: string, data: Record<string, unknown>, version: number) {
  const result = DESTINATIONS && action==='candidate' ? await supabase.rpc('app_destination_candidate',{p_trip:tripId,p_version:version,p_data:data,p_currency:data.currency}) : await supabase.rpc('app_pretrip_write',{p_trip:tripId,p_action:action,p_data:data,p_expected_version:version});
  if (result.error) throw result.error;
  return result.data as {id: string | null; version: number};
 },
};
