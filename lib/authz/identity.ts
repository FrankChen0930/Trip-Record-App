/** Shared identity and organizer checks; no lifecycle dependency. */
import type { AuthzContext } from './types.ts';
import type { Decision } from './policy.ts';
export function platformAccess(c: AuthzContext): Decision {
  if (!c.account) return { allow: false, reason: 'unauthenticated' };
  if (!c.member || !c.account.emailVerified || c.account.suspended || c.member.status !== 'active' || c.member.accountId !== c.account.id) return { allow: false, reason: 'platform_inactive' };
  return { allow: true, reason: 'allowed' };
}
export const isParticipant = (c: AuthzContext): boolean => !!c.member && c.participants.some(p => p.tripId === c.trip.id && p.memberId === c.member!.id);
export const organizer = (c: AuthzContext): boolean => isParticipant(c) && c.member?.id === c.trip.organizerMemberId;
export function organizerAuthority(c: AuthzContext): Decision {
  const base = platformAccess(c);
  if (!base.allow) return base;
  if (c.channel === 'mcp') return { allow: false, reason: 'mcp_denied' };
  return organizer(c) ? { allow: true, reason: 'allowed' } : { allow: false, reason: 'organizer_required' };
}
