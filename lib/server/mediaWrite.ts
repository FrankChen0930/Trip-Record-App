import type { AuthResult } from '../serverAuth.ts';
import { AccessError } from '../serverAuth.ts';
/** Called after live trip qualification, before signing any upload. */
export async function authorizeMediaWrite(auth: AuthResult, tripId: string, phase1 = process.env.NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP === '1') {
  if (!phase1) return;
  const { data, error } = await auth.client.rpc('app_trip_content_writable', { p_trip: tripId, p_kind: 'trip_photos', p_op: 'INSERT' });
  if (error) throw new AccessError('AUTHORIZATION_UNAVAILABLE', 503);
  if (data !== true) throw new AccessError('TRIP_LIFECYCLE_LOCKED', 403);
}
