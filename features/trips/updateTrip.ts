import type { SupabaseClient } from '@supabase/supabase-js';
export const TRIP_VERSION_CONFLICT = '旅程已被其他人更新，請重新整理後再試。';
/** Shared by basic trip edits and plan settings. Version comes from the edited snapshot. */
export async function updateTripWithVersion(client: Pick<SupabaseClient, 'from'>, id: string, payload: Record<string, unknown>, expectedVersion: number | undefined, phase1: boolean) {
  if (phase1 && (!Number.isSafeInteger(expectedVersion) || expectedVersion! < 1)) throw new Error(TRIP_VERSION_CONFLICT);
  const query = client.from('trips').update(payload).eq('id', id);
  const result = await (phase1 ? query.eq('version', expectedVersion!) : query).select(phase1 ? 'id,version' : 'id') as unknown as { data: { id: string; version?: number }[] | null; error: { message: string } | null };
  if (result.error) throw new Error(result.error.message);
  if (phase1 && result.data?.length !== 1) throw new Error(TRIP_VERSION_CONFLICT);
  return result;
}
