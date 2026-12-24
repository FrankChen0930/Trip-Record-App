/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Binding never changes member ID. */
import type { AuthzContext, Invitation, Member, PlatformAccount } from './types.ts';
// @ts-expect-error TS5097: Node strip-types requires .ts.
import { canManageGroup } from './policy.ts';
export type BindingProof = { type: 'email_bound'; invitation: Invitation; successfullyAccepted: boolean } | { type: 'admin_confirmation'; actor: AuthzContext; groupId: string; confirmed: boolean };
export function bindMember(member: Member, account: PlatformAccount, allMembers: readonly Member[], proof: BindingProof, now: string) {
  if (member.accountId || allMembers.some(m => m.accountId === account.id)) return { ok: false as const, reason: 'binding_conflict' as const, member };
  if (member.status !== 'unbound' || account.suspended || !account.emailVerified || account.provider !== 'google') return { ok: false as const, reason: 'identity_invalid' as const, member };
  const valid = proof.type === 'admin_confirmation'
    ? proof.confirmed && (proof.actor.member?.platformRole === 'owner' || proof.actor.memberships.some(m => m.memberId === member.id && m.groupId === proof.groupId) || (proof.actor.trip.groupId === proof.groupId && proof.actor.participants.some(p => p.tripId === proof.actor.trip.id && p.memberId === member.id))) && canManageGroup({ ...proof.actor, now }, proof.groupId).allow
    : proof.successfullyAccepted && proof.invitation.bindingMemberId === member.id && proof.invitation.mode === 'email_bound' && !proof.invitation.revokedAt && Date.parse(proof.invitation.expiresAt) > Date.parse(now) && proof.invitation.boundEmail?.toLowerCase() === account.email.trim().toLowerCase();
  return valid ? { ok: true as const, reason: 'bound' as const, member: { ...member, accountId: account.id, status: 'active' as const } } : { ok: false as const, reason: 'proof_required' as const, member };
}
export function legacyClaim(method: 'pin' | 'nickname' | 'local_identity_switch') { return { ok: false as const, reason: 'disabled' as const, method }; }
export const canIncludeInExpenses = (member: Member): boolean => ['unbound', 'active', 'suspended', 'archived'].includes(member.status);
