import { hotfixTripAllowed } from '../authz/hotfix.ts';
import type { AuthResult } from '../serverAuth.ts';
import { ServerDataError } from './errors.ts';
/** Compatibility adapter: API_SECURITY_MATRIX semantics, deliberately separate from Phase1. */
export async function authorizeHotfixTrip(auth: AuthResult, tripId: string, phase1 = process.env.NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP === '1') {
  if (phase1) {
    const { data, error } = await auth.client.rpc('app_trip_role', { p_trip: tripId });
    if (error) throw new ServerDataError('AUTHORIZATION_UNAVAILABLE', 503);
    if (data !== 'organizer' && data !== 'participant') throw new ServerDataError('TRIP_FORBIDDEN', 403);
    return;
  }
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
