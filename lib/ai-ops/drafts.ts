import type { SupabaseClient } from '@supabase/supabase-js';
import { ServerDataError } from '../server/errors.ts';
import type { PlanRow } from './port.ts';
/** Caller RLS only. Plans are physically deleted in the current schema (no deleted_at).
 * Exclude active before LIMIT so keyset pages cannot lose an inactive row. */
export async function readDraftRows(client: SupabaseClient, tripId: string, after: string | null, count: number): Promise<PlanRow[]> {
 const active = await client.from('trips').select('active_plan_id').eq('id', tripId).maybeSingle();
 if (active.error || !active.data) throw new ServerDataError('DATA_UNAVAILABLE', 503);
 let query = client.from('trip_plans').select('id,trip_id,name').eq('trip_id', tripId).order('id').limit(count);
 if (active.data.active_plan_id) query = query.neq('id', active.data.active_plan_id);
 if (after) query = query.gt('id', after);
 const rows = await query;
 if (rows.error) throw new ServerDataError('DATA_UNAVAILABLE', 503);
 return rows.data ?? [];
}
