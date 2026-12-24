/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Binding never changes member ID. */
import type { AuthzContext, Invitation, Member, PlatformAccount, GroupMembership } from './types.ts';
import { canBindMember } from './policy.ts';
export type BindingProof = { type: 'email_bound'; invitation: Invitation; successfullyAccepted: boolean; actor: AuthzContext; targetMemberships: readonly GroupMembership[] } | { type: 'admin_confirmation'; actor: AuthzContext; groupId: string; confirmed: boolean; targetMemberships: readonly GroupMembership[] };
export function bindMember(member: Member, account: PlatformAccount, allMembers: readonly Member[], proof: BindingProof, now: string) {
  if (member.accountId || allMembers.some(m => m.accountId === account.id)) return { ok: false as const, reason: 'binding_conflict' as const, member };
  if (member.status !== 'unbound' || account.suspended || !account.emailVerified || account.provider !== 'google') return { ok: false as const, reason: 'identity_invalid' as const, member };
  const groupId = proof.type === 'admin_confirmation' ? proof.groupId : proof.invitation.target.groupId;
  const confirmed = proof.type === 'admin_confirmation' ? proof.confirmed : proof.invitation.confirmPrivilegedBinding === true;
  const authority = canBindMember({ ...proof.actor, now }, member, proof.targetMemberships, groupId, confirmed).allow;
  const valid = authority && (proof.type === 'admin_confirmation'
    ? proof.confirmed
    : proof.actor.member?.id === proof.invitation.createdByMemberId && proof.successfullyAccepted && proof.invitation.bindingMemberId === member.id && proof.invitation.mode === 'email_bound' && !proof.invitation.revokedAt && Date.parse(proof.invitation.expiresAt) > Date.parse(now) && proof.invitation.boundEmail?.toLowerCase() === account.email.trim().toLowerCase());
  return valid ? { ok: true as const, reason: 'bound' as const, member: { ...member, accountId: account.id, status: 'active' as const } } : { ok: false as const, reason: 'proof_required' as const, member };
}
export function legacyClaim(method: 'pin' | 'nickname' | 'local_identity_switch') { return { ok: false as const, reason: 'disabled' as const, method }; }
export const canIncludeInExpenses = (member: Member): boolean => ['unbound', 'active', 'suspended', 'archived'].includes(member.status);
