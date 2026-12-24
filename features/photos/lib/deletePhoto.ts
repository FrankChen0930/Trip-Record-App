import type { SupabaseClient } from '@supabase/supabase-js';

type DeleteFailure = { code: string; status: number };

// The caller verifies the live photo, trip access and every object key first.
export async function deletePhoto(
  client: Pick<SupabaseClient, 'from' | 'rpc'>,
  photoId: string,
  keys: string[],
  deleteObject: (key: string) => Promise<unknown>,
): Promise<DeleteFailure | null> {
  if (keys.length) {
    // This narrowly authorized RPC checks original and thumbnail aliases globally,
    // including references hidden from the caller by RLS. No local-query fallback.
    const { data: shared, error } = await client.rpc('app_photo_object_shared', { p_photo: photoId });
    if (error || typeof shared !== 'boolean') return { code: 'PHOTO_REFERENCE_CHECK_FAILED', status: 503 };
    // Shared objects stay available to other rows; this row can still be removed.
    if (!shared) for (const key of keys) await deleteObject(key);
  }
  const { data: removed, error } = await client.from('trip_photos').delete().eq('id', photoId).select('id');
  return error || removed?.length !== 1 ? { code: 'PHOTO_DELETE_FAILED', status: 409 } : null;
}
