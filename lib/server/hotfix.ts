import { hotfixTripAllowed } from '../authz/hotfix.ts';
import type { AuthResult } from '../serverAuth.ts';
import { ServerDataError } from './errors.ts';
/** Compatibility adapter: API_SECURITY_MATRIX semantics, deliberately separate from Phase1. */
export async function authorizeHotfixTrip(auth: AuthResult, tripId: string) {
  const { data: trip, error } = await auth.client.from('trips').select('id,group_id').eq('id', tripId).maybeSingle();
  if (error) throw new ServerDataError('AUTHORIZATION_UNAVAILABLE', 503);
  if (!trip) throw new ServerDataError('TRIP_FORBIDDEN', 403);
  if (!auth.admin) {
    if (!trip.group_id) throw new ServerDataError('TRIP_FORBIDDEN', 403);
    const { data, error: groupError } = await auth.client.from('group_members').select('id').eq('member_id', auth.memberId).eq('group_id', trip.group_id).limit(1);
    if (groupError) throw new ServerDataError('AUTHORIZATION_UNAVAILABLE', 503);
    if (!hotfixTripAllowed({ exists: true, admin: false, hasGroup: true, memberOfGroup: !!data?.length })) throw new ServerDataError('TRIP_FORBIDDEN', 403);
  }
}
