import type { SupabaseClient } from '@supabase/supabase-js';
import { ServerDataError } from '../server/errors.ts';
export interface SummaryRow { id: string; name: string | null; start_date: string; end_date: string | null }
export interface CandidateRow { id: string; trip_id: string; title: string; category: string }
export interface ItemRow { id: string; trip_id: string; plan_id: string | null; day: number; location: string; start_time: string | null; end_time: string | null; item_type: string }
export interface PlanRow { id: string; trip_id: string; name: string }
export interface VoteRow { trip_id: string; candidate_id: string; member_id: string; preference: number }
/** Trusted, caller-scoped data port. No import, prepare, receipt or mutation capability. */
export interface ReadPort {
 summaries(after: string | null, count: number): Promise<SummaryRow[]>;
 candidates(tripId: string, after: string | null, count: number): Promise<CandidateRow[]>;
 plan(tripId: string, planId: string): Promise<PlanRow | null>;
 activePlan(tripId: string): Promise<string | null>;
 itinerary(tripId: string, draft: boolean, day: number): Promise<ItemRow[]>;
 votes(tripId: string, candidateIds: string[]): Promise<VoteRow[]>;
 eligible(tripId: string): Promise<string[]>;
}
function checked<T>(r: { data: T; error: unknown }): T {
 if (r.error) throw new ServerDataError('DATA_UNAVAILABLE', 503);
 return r.data;
}
/** Same caller-JWT sources as tripsApi/itineraryApi/pretripApi, with narrow selects. */
export class SupabaseReadPort implements ReadPort {
 private readonly client: SupabaseClient;
 constructor(client: SupabaseClient) { this.client = client; }
 async summaries(after: string | null, count: number): Promise<SummaryRow[]> {
  let query = this.client.rpc('app_trip_summaries').select('id,name,start_date,end_date').order('id').limit(count);
  if (after) query = query.gt('id', after);
  return (checked(await query) ?? []) as SummaryRow[];
 }
 async candidates(tripId: string, after: string | null, count: number): Promise<CandidateRow[]> {
  let query = this.client.from('trip_bucket_list').select('id,trip_id,title,category').eq('trip_id', tripId).order('id').limit(count);
  if (after) query = query.gt('id', after);
  return checked(await query) ?? [];
 }
 async plan(tripId: string, planId: string): Promise<PlanRow | null> {
  return checked(await this.client.from('trip_plans').select('id,trip_id,name').eq('trip_id', tripId).eq('id', planId).maybeSingle());
 }
 async activePlan(tripId: string): Promise<string | null> {
  const row = checked(await this.client.from('trips').select('active_plan_id').eq('id', tripId).maybeSingle());
  if (!row) throw new ServerDataError('NOT_FOUND', 404);
  return row.active_plan_id;
 }
 async itinerary(tripId: string, draft: boolean, day: number): Promise<ItemRow[]> {
  const rows: ItemRow[] = [];
  for (let offset = 0; ; offset += 500) {
   const page = checked(await this.client.rpc(draft ? 'app_pretrip_items' : 'app_formal_itinerary', { p_trip: tripId })
    .select('id,trip_id,plan_id,day,location,start_time,end_time,item_type').eq('day', day).order('id').range(offset, offset + 499)) as ItemRow[] ?? [];
   rows.push(...page);
   if (page.length < 500) return rows;
   if (rows.length >= 10000) throw new ServerDataError('DATA_UNAVAILABLE', 503);
  }
 }
 async votes(tripId: string, ids: string[]): Promise<VoteRow[]> {
  if (!ids.length) return [];
  // Fetch pages explicitly: PostgREST's 1000-row cap must never silently change a tally.
  const rows: VoteRow[] = [];
  for (let offset = 0; ; offset += 500) {
   const page: VoteRow[] = checked(await this.client.from('candidate_votes').select('trip_id,candidate_id,member_id,preference')
    .eq('trip_id', tripId).in('candidate_id', ids).order('candidate_id').order('member_id').range(offset, offset + 499)) ?? [];
   rows.push(...page);
   if (page.length < 500) return rows;
   if (rows.length >= 10000) throw new ServerDataError('DATA_UNAVAILABLE', 503);
  }
 }
 async eligible(tripId: string): Promise<string[]> {
  const rows: { member_id: string }[] = [];
  for (let offset = 0; ; offset += 500) {
   const page: { member_id: string }[] = checked(await this.client.rpc('app_pretrip_voters', { p_trip: tripId })
    .select('member_id').order('member_id').range(offset, offset + 499)) as { member_id: string }[] ?? [];
   rows.push(...page);
   if (page.length < 500) return rows.map(r => r.member_id);
   if (rows.length >= 10000) throw new ServerDataError('DATA_UNAVAILABLE', 503);
  }
 }
}
