/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. No persistence or raw-token storage. */
import type { AuthzContext, Group, GroupMembership, Id, Invitation, InviteApplication, InviteMode, InviteTarget, Member, PlatformAccount, Trip, TripParticipant } from './types.ts';
import { canInvite, canApproveApplication, canBindMember } from './policy.ts';
export type InviteError = 'invalid_input' | 'admin_grant_forbidden' | 'authority_denied' | 'target_invalid' | 'expired' | 'revoked' | 'full' | 'identity_required' | 'explicit_accept_required' | 'wrong_email' | 'inactive' | 'application_not_pending' | 'application_mismatch';
export type Result<T> = { ok: true; value: T } | { ok: false; reason: InviteError };
const fail = (reason: InviteError): Result<never> => ({ ok: false, reason });
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export interface TargetSnapshot { groups: readonly Group[]; trips: readonly Trip[]; members?: readonly Member[]; memberships?: readonly GroupMembership[] }
function targetValid(target: InviteTarget, snapshot: TargetSnapshot): boolean {
  return snapshot.groups.some(g => g.id === target.groupId) && (target.type === 'group' || snapshot.trips.some(t => t.id === target.tripId && t.groupId === target.groupId));
}
export interface CreateInvitationInput {
  id: Id; name?: string; target: InviteTarget; mode?: InviteMode; tokenHash: string; expiresAt?: string;
  maxUses?: number; note?: string; boundEmail?: string; platformRole?: string; groupRole?: string; existingAccountId?: Id; bindingMemberId?: Id; confirmPrivilegedBinding?: boolean;
}
export function createInvitation(actor: AuthzContext, input: CreateInvitationInput, snapshot: TargetSnapshot): Result<Invitation> {
  if ((input.platformRole && input.platformRole !== 'member') || (input.groupRole && input.groupRole !== 'member')) return fail('admin_grant_forbidden');
  if (!targetValid(input.target, snapshot)) return fail('target_invalid');
  if (input.existingAccountId && (input.target.type !== 'trip' || !input.existingAccountId.trim())) return fail('invalid_input');
  if (!canInvite(actor, input.target, !input.existingAccountId).allow) return fail('authority_denied');
  const mode = input.mode ?? 'review', now = Date.parse(actor.now);
  if (!Number.isFinite(now)) return fail('invalid_input');
  const expiresAt = input.expiresAt ?? new Date(now + 7 * 86400_000).toISOString();
  if (input.bindingMemberId && (mode !== 'email_bound' || !input.bindingMemberId.trim())) return fail('invalid_input');
  if (input.bindingMemberId) {
    const target = snapshot.members?.find(m => m.id === input.bindingMemberId);
    if (!target || !snapshot.memberships || !canBindMember(actor, target, snapshot.memberships, input.target.groupId, input.confirmPrivilegedBinding).allow) return fail('authority_denied');
  }
  const maxUses = input.maxUses ?? (mode === 'email_bound' ? 1 : 10);
  if (!input.id.trim() || !/^[a-f0-9]{64}$/i.test(input.tokenHash) || !['quick', 'review', 'email_bound'].includes(mode) || !['group', 'group_trip', 'trip'].includes(input.target.type) || !(Date.parse(expiresAt) > now) || !Number.isSafeInteger(maxUses) || maxUses < 1 || (mode === 'email_bound' && (maxUses !== 1 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.boundEmail ?? '')))) return fail('invalid_input');
  return ok({ id: input.id, name: input.name?.trim() ?? '', target: { ...input.target }, mode, tokenHash: input.tokenHash.toLowerCase(), createdByMemberId: actor.member!.id, expiresAt, maxUses, usedCount: 0, version: 0, note: input.note ?? '', ...(input.bindingMemberId ? { bindingMemberId: input.bindingMemberId, confirmPrivilegedBinding: input.confirmPrivilegedBinding === true } : {}), ...(input.existingAccountId ? { existingAccountId: input.existingAccountId } : {}), ...(mode === 'email_bound' ? { boundEmail: input.boundEmail!.trim().toLowerCase() } : {}) });
}
function validity(invite: Invitation, now: string, checkSeats = true): InviteError | undefined {
  if (invite.revokedAt) return 'revoked';
  if (!(Date.parse(invite.expiresAt) > Date.parse(now))) return 'expired';
  if (!Number.isSafeInteger(invite.usedCount) || !Number.isSafeInteger(invite.maxUses) || !Number.isSafeInteger(invite.version) || invite.version < 0 || invite.usedCount < 0 || invite.maxUses < 1) return 'invalid_input';
  if (checkSeats && invite.usedCount >= invite.maxUses) return 'full';
}
/** Generic metadata only; no token digest, bound email, group/trip data, note or roster. */
export function previewInvitation(invite: Invitation, now: string) {
  const error = validity(invite, now);
  return { available: !error, reason: error ?? 'available', mode: invite.mode };
}
export interface JoinState extends TargetSnapshot {
  bindingCreator?: AuthzContext;
  memberships: readonly GroupMembership[]; participants: readonly TripParticipant[];
  receipts: readonly { invitationId: Id; accountId: Id; memberId: Id }[];
  applications: readonly InviteApplication[]; members: readonly Member[];
}
export interface InviteIdentity { account: PlatformAccount; member: Member; explicitAccept: boolean }
export interface JoinChangeSet {
  kind: 'joined' | 'already_joined' | 'pending';
  membership?: GroupMembership; participant?: TripParticipant; application?: InviteApplication;
  activateMember?: { memberId: Id; accountId: Id };
  receipt?: { invitationId: Id; accountId: Id; memberId: Id };
  /** All writes, including both relations, receipt and application status, share one transaction. */
  conditionalUpdate?: { invitationId: Id; expectedUsedCount: number; expectedVersion: number; nextUsedCount: number; nextVersion: number; requireNotRevoked: true; expiresAfter: string };
}
function identityError(identity: InviteIdentity): InviteError | undefined {
  const { account, member } = identity;
  if (account.suspended || member.status === 'suspended' || member.status === 'archived') return 'inactive';
  if (!account.emailVerified || account.provider !== 'google' || (member.accountId && member.accountId !== account.id)) return 'identity_required';
  if (!identity.explicitAccept) return 'explicit_accept_required';
}
function alreadyJoined(invite: Invitation, identity: InviteIdentity, state: JoinState): boolean {
  if (state.receipts.some(r => r.invitationId === invite.id && r.accountId === identity.account.id && r.memberId === identity.member.id)) return true;
  if (identity.member.status !== 'active' || identity.member.accountId !== identity.account.id) return false;
  const group = state.memberships.some(g => g.groupId === invite.target.groupId && g.memberId === identity.member.id);
  const target = invite.target;
  const trip = target.type !== 'group' && state.participants.some(p => p.tripId === target.tripId && p.memberId === identity.member.id);
  return invite.target.type === 'group' ? group : invite.target.type === 'trip' ? trip : group && trip;
}
function prepare(invite: Invitation, identity: InviteIdentity, state: JoinState, now: string): Result<JoinChangeSet> {
  const error = identityError(identity) ?? validity(invite, now, false);
  if (error) return fail(error);
  if (!targetValid(invite.target, state)) return fail('target_invalid');
  if (invite.existingAccountId && (invite.target.type !== 'trip' || invite.existingAccountId !== identity.account.id || identity.member.status !== 'active' || identity.member.accountId !== identity.account.id || !state.members.some(m => m.id === identity.member.id && m.accountId === identity.account.id && m.status === 'active'))) return fail('identity_required');
  if (state.members.some(m => m.accountId === identity.account.id && m.id !== identity.member.id)) return fail('identity_required');
  const existingMember = state.members.find(m => m.id === identity.member.id);
  if (invite.bindingMemberId && invite.bindingMemberId !== identity.member.id) return fail('identity_required');
  if (existingMember && !existingMember.accountId && (invite.mode !== 'email_bound' || invite.bindingMemberId !== existingMember.id)) return fail('identity_required');
  if (invite.bindingMemberId && !existingMember) return fail('identity_required');
  if (invite.bindingMemberId && existingMember && !existingMember.accountId) {
    const creator = state.bindingCreator;
    if (!creator || creator.member?.id !== invite.createdByMemberId || !canBindMember({ ...creator, now }, existingMember, state.memberships, invite.target.groupId, invite.confirmPrivilegedBinding).allow) return fail('authority_denied');
  }
  if (invite.mode === 'email_bound' && (invite.maxUses !== 1 || identity.account.email.trim().toLowerCase() !== invite.boundEmail?.toLowerCase())) return fail('wrong_email');
  if (alreadyJoined(invite, identity, state)) return ok({ kind: 'already_joined' });
  const seats = validity(invite, now);
  return seats ? fail(seats) : ok({ kind: 'joined' });
}
function changes(invite: Invitation, identity: InviteIdentity, state: JoinState, now: string): JoinChangeSet {
  const memberId = identity.member.id, target = invite.target;
  const membership = target.type !== 'trip' && !state.memberships.some(g => g.groupId === target.groupId && g.memberId === memberId) ? { groupId: target.groupId, memberId, role: 'member' as const } : undefined;
  const participant: TripParticipant | undefined = target.type !== 'group' && !state.participants.some(p => p.tripId === target.tripId && p.memberId === memberId) ? { tripId: target.tripId, memberId, kind: target.type === 'group_trip' || state.memberships.some(g => g.groupId === target.groupId && g.memberId === memberId) ? 'group_member' : state.memberships.some(g => g.memberId === memberId) ? 'cross_group' : 'one_off' } : undefined;
  return { kind: 'joined', membership, participant, activateMember: identity.member.status === 'unbound' || !identity.member.accountId ? { memberId, accountId: identity.account.id } : undefined, receipt: { invitationId: invite.id, accountId: identity.account.id, memberId }, conditionalUpdate: { invitationId: invite.id, expectedUsedCount: invite.usedCount, expectedVersion: invite.version, nextUsedCount: invite.usedCount + 1, nextVersion: invite.version + 1, requireNotRevoked: true, expiresAfter: now } };
}
export function acceptInvitation(invite: Invitation, identity: InviteIdentity, state: JoinState, now: string, applicationId: Id): Result<JoinChangeSet> {
  const prepared = prepare(invite, identity, state, now);
  if (!prepared.ok || prepared.value.kind === 'already_joined') return prepared;
  if (invite.mode !== 'review') return ok(changes(invite, identity, state, now));
  const existing = state.applications.find(a => a.invitationId === invite.id && a.accountId === identity.account.id && a.status === 'pending');
  if (!applicationId.trim()) return fail('invalid_input');
  return ok({ kind: 'pending', application: existing ?? { id: applicationId, invitationId: invite.id, accountId: identity.account.id, memberId: identity.member.id, status: 'pending', createdAt: now } });
}
export function approveApplication(actor: AuthzContext, invite: Invitation, application: InviteApplication, identity: InviteIdentity, state: JoinState): Result<JoinChangeSet> {
  if (invite.mode !== 'review' || application.invitationId !== invite.id || application.accountId !== identity.account.id || application.memberId !== identity.member.id) return fail('application_mismatch');
  if (application.status !== 'pending') return fail('application_not_pending');
  if (!canApproveApplication(actor, invite.target).allow) return fail('authority_denied');
  const prepared = prepare(invite, identity, state, actor.now);
  if (!prepared.ok) return prepared;
  const joined = prepared.value.kind === 'already_joined' ? prepared.value : changes(invite, identity, state, actor.now);
  return ok({ ...joined, application: { ...application, status: 'approved' } });
}
/** Sequential simulation reserves local counts. Persistence still executes each CAS transaction. */
export function batchApproveApplications(actor: AuthzContext, invite: Invitation, items: readonly { application: InviteApplication; identity: InviteIdentity }[], state: JoinState) {
  let current = { ...invite }, snapshot = state;
  return items.map(item => {
    const result = approveApplication(actor, current, item.application, item.identity, snapshot);
    if (result.ok) {
      const change = result.value;
      if (change.conditionalUpdate) current = { ...current, usedCount: change.conditionalUpdate.nextUsedCount, version: change.conditionalUpdate.nextVersion };
      snapshot = { ...snapshot, memberships: [...snapshot.memberships, ...(change.membership ? [change.membership] : [])], participants: [...snapshot.participants, ...(change.participant ? [change.participant] : [])], receipts: [...snapshot.receipts, ...(change.receipt ? [change.receipt] : [])], applications: snapshot.applications.map(a => a.id === change.application?.id ? change.application : a) };
    }
    return { applicationId: item.application.id, result };
  });
}
export function revokeInvitation(actor: AuthzContext, invite: Invitation): Result<Invitation> {
  if (!canApproveApplication(actor, invite.target).allow) return fail('authority_denied');
  return ok(invite.revokedAt ? invite : { ...invite, revokedAt: actor.now, version: invite.version + 1 });
}
export function transitionApplication(application: InviteApplication, status: 'rejected' | 'expired' | 'withdrawn', actor: AuthzContext, invite: Invitation): Result<InviteApplication> {
  if (application.invitationId !== invite.id) return fail('application_mismatch');
  if (application.status !== 'pending') return fail('application_not_pending');
  const authority = status === 'withdrawn' ? !!actor.account?.emailVerified && !actor.account.suspended && actor.account.id === application.accountId && actor.member?.status !== 'suspended' && actor.member?.status !== 'archived' : status === 'expired' ? Date.parse(actor.now) >= Date.parse(invite.expiresAt) : canApproveApplication(actor, invite.target).allow;
  return authority ? ok({ ...application, status }) : fail('authority_denied');
}
export function generateInviteToken(rng: (bytes: Uint8Array) => Uint8Array = bytes => crypto.getRandomValues(bytes)): string {
  const bytes = rng(new Uint8Array(32));
  if (bytes.length !== 32) throw new Error('invalid_rng_length');
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}
export async function hashToken(token: string, digest: (bytes: Uint8Array) => Promise<ArrayBuffer> = bytes => crypto.subtle.digest('SHA-256', new Uint8Array(bytes))): Promise<string> {
  const hash = await digest(new TextEncoder().encode(token));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
