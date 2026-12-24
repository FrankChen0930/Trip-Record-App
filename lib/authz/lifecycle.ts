/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Spec §2.3. */
import type { AuthzContext, Lifecycle, Trip, TripAction } from './types.ts';
function localDate(now: string, timezone: string): string {
  if (!Number.isFinite(Date.parse(now))) throw new Error('invalid_now');
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
  return ['year', 'month', 'day'].map(type => parts.find(p => p.type === type)!.value).join('-');
}
export function computeLifecycle(trip: Trip, now: string): Lifecycle {
  if (trip.manualLifecycle) return trip.manualLifecycle;
  if (trip.lifecycle === 'completed' || trip.lifecycle === 'archived') return trip.lifecycle;
  if (localDate(now, trip.startTimezone) < trip.startLocalDate) return 'planning';
  return localDate(now, trip.endTimezone) > trip.endLocalDate ? 'wrap_up' : 'traveling';
}
export function lifecycleAllows(trip: Trip, now: string, action: TripAction): boolean {
  const state = computeLifecycle(trip, now);
  if (['view_list', 'read_summary', 'read_field', 'read_private_doc', 'manage_participants', 'change_visibility', 'delete_reopen'].includes(action)) return true;
  if (state === 'archived') return false;
  if (state === 'completed') return ['upload_photo', 'remove_photo', 'edit_journal'].includes(action);
  return !(state === 'wrap_up' && action === 'ai_add');
}
export function reopenTrip(c: AuthzContext, reason: string, expectedVersion: number): { ok: true; trip: Trip } | { ok: false; reason: string } {
  if (!c.account || c.account.suspended || !c.member || c.member.status !== 'active' || c.member.accountId !== c.account.id || c.member.id !== c.trip.organizerMemberId || c.channel === 'mcp' || !c.participants.some(p => p.tripId === c.trip.id && p.memberId === c.member!.id)) return { ok: false, reason: 'organizer_required' };
  if (!reason.trim()) return { ok: false, reason: 'reason_required' };
  if (expectedVersion !== c.trip.version) return { ok: false, reason: 'version_conflict' };
  if (!['completed', 'archived'].includes(computeLifecycle(c.trip, c.now))) return { ok: false, reason: 'not_closed' };
  const version = c.trip.version + 1;
  return { ok: true, trip: { ...c.trip, lifecycle: 'wrap_up', manualLifecycle: 'wrap_up', version, reopenRecords: [...c.trip.reopenRecords, { reason: reason.trim(), at: c.now, byMemberId: c.member.id, version }] } };
}
export function completionWarnings(flags: { unsettledExpenses: boolean; unconfirmedVisits: boolean; pendingUploads: boolean }): string[] {
  return Object.entries(flags).filter(([, value]) => value).map(([key]) => key);
}
