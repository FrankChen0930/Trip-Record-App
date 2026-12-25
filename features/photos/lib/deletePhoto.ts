import type { SupabaseClient } from '@supabase/supabase-js';

type DeleteFailure = { code: string; status: number };

// The caller verifies the live photo, trip access and every object key first.
export async function deletePhoto(
  client: Pick<SupabaseClient, 'from' | 'rpc'>,
  photoId: string,
  keys: string[],
  deleteObject: (key: string) => Promise<unknown>,
): Promise<DeleteFailure | null> {
  let shared = true;
  if (keys.length) {
    // This narrowly authorized RPC checks original and thumbnail aliases globally,
    // including references hidden from the caller by RLS. No local-query fallback.
    const { data: referenced, error } = await client.rpc('app_photo_object_shared', { p_photo: photoId });
    if (error || typeof referenced !== 'boolean') return { code: 'PHOTO_REFERENCE_CHECK_FAILED', status: 503 };
    // Shared objects stay available to other rows; this row can still be removed.
    shared = referenced;
  }
  const { data: removed, error } = await client.from('trip_photos').delete().eq('id', photoId).select('id');
  if (error || removed?.length !== 1) return { code: 'PHOTO_DELETE_FAILED', status: 409 };
  // DB policies/triggers authorize and audit the deletion before any destructive I/O.
  // Cleanup failures leave orphan objects, never missing objects on live denied rows.
  if (!shared) for (const key of keys) await deleteObject(key);
  return null;
}
