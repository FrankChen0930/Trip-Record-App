import type { SupabaseClient } from '@supabase/supabase-js';
import { requireMember, requireTrip, authErrorResponse, AccessError, type AuthResult } from './serverAuth.ts';
import { checkOrigin } from './apiGuard.ts';
import { isPhotoObjectKey, thumbKeyFor } from '../features/photos/lib/keys.ts';

export const MEDIA_TTL_SECONDS = 900;
export type SignedMedia = { url: string; expiresAt: number; thumbFallback?: true };
export type SignedMediaMap = Record<string, SignedMedia>;
type Dependencies = {
  authorize?: (req: Request) => Promise<AuthResult>;
  trip?: (auth: AuthResult, id: string) => Promise<void>;
  sign: (key: string, ttl: number) => Promise<string>;
  now?: () => number;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Only persisted, RLS-visible keys reach this check. Keys in the current grammar
// must pass its trip-prefix check; legacy keys use the conservative safety check.
function isLegacyObjectKey(key: unknown): key is string {
  return typeof key === 'string' && key.length > 0 && key.length <= 512 &&
    !key.startsWith('/') && !key.includes('\\') &&
    !key.includes('://') && !key.split('/').includes('..') &&
    !/[\p{Cc}]/u.test(key) && !isPhotoObjectKey(key);
}
const imageExtension = /\.(?:webp|jpg|jpeg|png|gif)$/i;
// Shared by the actual route and network-free route tests. No client-supplied object keys.
export async function photoUrlsResponse(req: Request, deps: Dependencies): Promise<Response> {
  let response: Response;
  try {
    const denied = checkOrigin(req);
    if (denied) return noStore(denied);
    const auth = await (deps.authorize ?? requireMember)(req);
    const body = await req.json().catch(() => null);
    if (!body || !uuid.test(body.tripId ?? '') || !Array.isArray(body.photoIds) || body.photoIds.length > 100 ||
      body.photoIds.some((id: unknown) => typeof id !== 'string' || !uuid.test(id)) || !['thumb', 'original'].includes(body.variant))
      throw new AccessError('INVALID_MEDIA_REQUEST', 400);
    await (deps.trip ?? requireTrip)(auth, body.tripId);
    const urls: SignedMediaMap = {};
    if (body.photoIds.length) {
      const { data, error } = await (auth.client as SupabaseClient).from('trip_photos')
        .select('id,trip_id,is_storage,storage_path').eq('trip_id', body.tripId).in('id', [...new Set(body.photoIds)]);
      if (error) throw new AccessError('AUTHORIZATION_UNAVAILABLE', 503);
      const expiresAt = (deps.now ?? Date.now)() + MEDIA_TTL_SECONDS * 1000;
      for (const row of data ?? []) {
        if (!body.photoIds.includes(row.id) || row.trip_id !== body.tripId || !row.is_storage ||
          !((isPhotoObjectKey(row.storage_path) && row.storage_path.startsWith(`trips/${body.tripId}/`)) ||
            isLegacyObjectKey(row.storage_path))) continue;
        const deriveThumb = body.variant === 'thumb' && imageExtension.test(row.storage_path);
        const key = deriveThumb ? thumbKeyFor(row.storage_path) : row.storage_path;
        urls[row.id] = { url: await deps.sign(key, MEDIA_TTL_SECONDS), expiresAt,
          ...(body.variant === 'thumb' && !deriveThumb ? { thumbFallback: true as const } : {}) };
      }
    }
    response = Response.json(urls);
  } catch (error) { response = authErrorResponse(error); }
  return noStore(response);
}
function noStore(response: Response) { response.headers.set('Cache-Control', 'no-store'); return response; }
