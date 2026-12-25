/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Trusted server snapshots only. */
import { platformAccess, isParticipant, organizer, organizerAuthority } from './identity.ts';
export { platformAccess, isParticipant } from './identity.ts';
import type { AuthzContext, InviteTarget, McpGrant, McpScope, MaintenanceSession, PrivateDocument, TripAction } from './types.ts';
import { lifecycleAllows } from './lifecycle.ts';
export const REASONS = ['binding_conflict', 'active_bound_member_required', 'allowed', 'unauthenticated', 'platform_inactive', 'not_related', 'field_private', 'participant_required', 'organizer_required', 'document_grant_required', 'group_admin_required', 'owner_required', 'group_member_required', 'lifecycle_locked', 'audit_required', 'maintenance_read', 'maintenance_write', 'mcp_denied', 'grant_denied', 'confirmation_required'] as const;
export type Reason = typeof REASONS[number];
export interface Decision { allow: boolean; reason: Reason; auditRequired?: boolean }
const yes = (reason: Reason = 'allowed'): Decision => ({ allow: true, reason });
const no = (reason: Reason): Decision => ({ allow: false, reason });
const inGroup = (c: AuthzContext, groupId = c.trip.groupId): boolean => !!c.member && c.memberships.some(g => g.groupId === groupId && g.memberId === c.member!.id);
const legacyEditor = (c: AuthzContext): boolean => c.trip.legacyGroupEdit === true && c.trip.visibility !== 'private' && inGroup(c) && !!c.member && (c.trip.legacySnapshotMemberIds ?? []).includes(c.member.id);
const owner = (c: AuthzContext): boolean => c.member?.platformRole === 'owner';
const readActions: readonly TripAction[] = ['view_list', 'read_summary', 'read_field', 'read_private_doc'];
function maintenance(c: AuthzContext, action: TripAction): Decision | undefined {
  const s = c.maintenance;
  if (!s || c.channel === 'mcp' || !owner(c) || s.ownerAccountId !== c.account?.id || !s.reason.trim() || s.endedAt || s.target.type !== 'trip' || s.target.id !== c.trip.id || !s.scope.includes(action)) return;
  const t = Date.parse(c.now), start = Date.parse(s.createdAt), reauth = Date.parse(s.reauthenticatedAt), end = Date.parse(s.expiresAt);
  if (![t, start, reauth, end].every(Number.isFinite) || t < start || reauth > start || reauth < start - 5 * 60_000 || end <= t || end <= start || end > start + 30 * 60_000) return;
  if (readActions.includes(action)) return { ...yes('maintenance_read'), auditRequired: true };
  if (!s.readOnly && s.writeGrants.includes(action) && lifecycleAllows(c.trip, c.now, action)) return { ...yes('maintenance_write'), auditRequired: true };
}
function gate(c: AuthzContext, action: TripAction, ordinary: () => Decision): Decision {
  const base = platformAccess(c);
  if (!base.allow) return base;
  return maintenance(c, action) ?? ordinary();
}
export function canViewTripInList(c: AuthzContext): Decision {
  return gate(c, 'view_list', () => isParticipant(c) || (inGroup(c) && (c.trip.visibility === 'limited' || c.trip.visibility === 'group_shared')) ? yes() : no('not_related'));
}
export function canReadTripSummary(c: AuthzContext): Decision {
  return gate(c, 'read_summary', () => isParticipant(c) || (inGroup(c) && (c.trip.visibility === 'limited' || c.trip.visibility === 'group_shared')) ? yes() : no('not_related'));
}
export const SUMMARY_FIELDS = ['name', 'cover', 'dates'] as const;
export const GROUP_SHARED_FIELDS = [...SUMMARY_FIELDS, 'published_itinerary', 'places', 'map', 'album'] as const;
export const PARTICIPANT_FIELDS = [...GROUP_SHARED_FIELDS, 'itinerary', 'shared_notes', 'drafts', 'expenses', 'vote_summary'] as const;
/** Unknown fields fail closed even for participants. Sensitive personal data uses canReadPrivateDoc. */
export function canReadTripField(c: AuthzContext, field: string): Decision {
  const base = platformAccess(c);
  if (!base.allow) return base;
  if (!(PARTICIPANT_FIELDS as readonly string[]).includes(field)) return no('field_private');
  return gate(c, 'read_field', () => {
    if (isParticipant(c) || legacyEditor(c)) return yes();
    if (!inGroup(c) || !['limited', 'group_shared'].includes(c.trip.visibility)) return no('not_related');
    const fields: readonly string[] = c.trip.visibility === 'limited' ? SUMMARY_FIELDS : GROUP_SHARED_FIELDS;
    return fields.includes(field) ? yes() : no('field_private');
  });
}
function write(c: AuthzContext, action: TripAction): Decision {
  return gate(c, action, () => !isParticipant(c) && !legacyEditor(c) ? no('participant_required') : !lifecycleAllows(c.trip, c.now, action) ? no('lifecycle_locked') : yes());
}
export const canEditItinerary = (c: AuthzContext): Decision => write(c, 'edit_itinerary');
export const canEditPlaces = (c: AuthzContext): Decision => write(c, 'edit_places');
export function canEditSharedExpenses(c: AuthzContext, expenseAuthorMemberId: string): Decision {
  const base = write(c, 'edit_expenses');
  return !base.allow ? base : expenseAuthorMemberId === c.member?.id ? base : no('field_private');
}
export const canVote = (c: AuthzContext): Decision => write(c, 'vote');
export const canUploadPhoto = (c: AuthzContext): Decision => write(c, 'upload_photo');
export const canEditJournal = (c: AuthzContext): Decision => write(c, 'edit_journal');
export const canAddAiContent = (c: AuthzContext): Decision => write(c, 'ai_add');
export function canRemovePhoto(c: AuthzContext, uploaderMemberId: string, auditFlag = false): Decision {
  const base = write(c, 'remove_photo');
  if (!base.allow) return base;
  if (uploaderMemberId === c.member?.id) return base;
  if (base.reason === 'maintenance_write' || organizer(c)) return auditFlag ? { ...base, auditRequired: true } : no('audit_required');
  return no('organizer_required');
}
function control(c: AuthzContext, action: TripAction): Decision {
  if (c.channel === 'mcp') return no('mcp_denied');
  return gate(c, action, () => organizer(c) ? yes() : no('organizer_required'));
}
export const canManageParticipants = (c: AuthzContext): Decision => control(c, 'manage_participants');
export const canChangeVisibility = (c: AuthzContext): Decision => control(c, 'change_visibility');
export const canDeleteOrReopenTrip = organizerAuthority;
export function canReadPrivateDoc(c: AuthzContext, doc: PrivateDocument): Decision {
  if (c.channel === 'mcp') return no('mcp_denied');
  if (doc.tripId !== c.trip.id) return no('document_grant_required');
  return gate(c, 'read_private_doc', () => isParticipant(c) && (doc.ownerMemberId === c.member?.id || doc.grantedMemberIds.includes(c.member!.id)) ? yes() : no('document_grant_required'));
}
export function canManageGroup(c: AuthzContext, groupId: string): Decision {
  const base = platformAccess(c);
  if (!base.allow) return base;
  if (c.channel === 'mcp') return no('mcp_denied');
  return owner(c) || c.memberships.some(g => g.groupId === groupId && g.memberId === c.member?.id && g.role === 'admin' && !!g.appointedByOwnerId) ? yes() : no('group_admin_required');
}
export function canCreateGroup(c: AuthzContext): Decision {
  const base = platformAccess(c);
  return !base.allow ? base : c.channel === 'mcp' ? no('mcp_denied') : owner(c) ? yes() : no('owner_required');
}
export function canAppointGroupAdmin(c: AuthzContext, target: import('./types.ts').Member): Decision {
  const base = canCreateGroup(c);
  return !base.allow ? base : (target.status !== 'active' || !target.accountId) ? no('active_bound_member_required') : base;
}
export function canBindMember(c: AuthzContext, target: import('./types.ts').Member, roles: readonly import('./types.ts').GroupMembership[], groupId: string, confirmed = false): Decision {
  const base = canManageGroup(c, groupId);
  if (!base.allow) return base;
  if (target.status !== 'unbound' || target.accountId) return no('binding_conflict');
  const memberships = roles.filter(g => g.memberId === target.id);
  const privileged = target.platformRole === 'owner' || memberships.some(g => g.role === 'admin');
  if (privileged && !(owner(c) && confirmed)) return no('binding_conflict');
  return owner(c) || (memberships.some(g => g.groupId === groupId && g.role === 'member') && memberships.every(g => g.groupId === groupId)) ? yes() : no('binding_conflict');
}
export function canCreateTripInGroup(c: AuthzContext, groupId: string): Decision {
  const base = platformAccess(c);
  return !base.allow ? base : c.channel === 'mcp' ? no('mcp_denied') : inGroup(c, groupId) ? yes() : no('group_member_required');
}
export function canInvite(c: AuthzContext, target: InviteTarget, newPlatformUser = true): Decision {
  if (target.type !== 'group' && (target.tripId !== c.trip.id || target.groupId !== c.trip.groupId)) return no('not_related');
  const admin = canManageGroup(c, target.groupId);
  if (admin.allow || newPlatformUser || target.type !== 'trip') return admin;
  return canManageParticipants(c);
}
export const canApproveApplication = (c: AuthzContext, target: InviteTarget): Decision => canInvite(c, target, true);
export interface McpRequest { scope: McpScope; field?: string; confirmedInApp?: boolean; existingOfficialItem?: boolean }
export function effectiveMcpPermission(c: AuthzContext, grant: McpGrant, request: McpRequest, ownerMemberIds: readonly string[]): Decision {
  const base = platformAccess(c);
  if (!base.allow) return base;
  if (!owner(c)) return no('owner_required');
  if (grant.createdByOwnerId !== c.member!.id || !ownerMemberIds.includes(grant.createdByOwnerId) || grant.accountId !== c.account?.id || grant.tripId !== c.trip.id || grant.revokedAt || (grant.expiresAt && !(Date.parse(grant.expiresAt) > Date.parse(c.now))) || !grant.scopes.includes(request.scope)) return no('grant_denied');
  const normal: AuthzContext = { ...c, channel: 'mcp', maintenance: undefined };
  if (request.field && !['name', 'dates', 'places', 'published_itinerary', 'itinerary', 'vote_summary'].includes(request.field)) return no('mcp_denied');
  if (request.scope === 'read_summary') return request.field && !(SUMMARY_FIELDS as readonly string[]).includes(request.field) ? no('mcp_denied') : canReadTripField(normal, request.field ?? 'name');
  if (request.scope === 'read_planning' || request.scope === 'read_votes') {
    const field = request.field ?? (request.scope === 'read_votes' ? 'vote_summary' : 'itinerary');
    const fields = request.scope === 'read_votes' ? ['vote_summary'] : ['name', 'dates', 'places', 'published_itinerary', 'itinerary'];
    return fields.includes(field) ? canReadTripField(normal, field) : no('mcp_denied');
  }
  if (request.scope === 'preview_import') return canAddAiContent(normal);
  if (request.scope === 'apply_import') {
    if (request.existingOfficialItem) return no('mcp_denied');
    const allowed = canEditItinerary(normal);
    if (!allowed.allow) return allowed;
    if (!lifecycleAllows(c.trip, c.now, 'ai_add')) return no('lifecycle_locked');
    return request.confirmedInApp ? allowed : no('confirmation_required');
  }
  return canAddAiContent(normal);
}

/** Human service creates/audits the session after verifying reauthentication evidence. */
export function createMaintenanceSession(c: AuthzContext, input: { id: string; reason: string; scope: readonly TripAction[]; expiresAt: string; reauthenticatedAt: string; readOnly?: boolean; writeGrants?: readonly TripAction[] }): { ok: true; session: MaintenanceSession } | { ok: false; reason: string } {
  const authority = canCreateGroup(c);
  if (!authority.allow) return { ok: false, reason: authority.reason };
  const now = Date.parse(c.now), reauth = Date.parse(input.reauthenticatedAt), end = Date.parse(input.expiresAt);
  if (!input.id.trim() || !input.reason.trim() || !input.scope.length || ![now, reauth, end].every(Number.isFinite) || end <= now || end > now + 30 * 60_000 || reauth > now || reauth < now - 5 * 60_000) return { ok: false, reason: 'invalid_session' };
  const writeGrants = input.writeGrants ?? [], readOnly = input.readOnly ?? true;
  if (writeGrants.some(action => !input.scope.includes(action) || readActions.includes(action)) || (readOnly && writeGrants.length)) return { ok: false, reason: 'invalid_session' };
  return { ok: true, session: { id: input.id, ownerAccountId: c.account!.id, reason: input.reason.trim(), target: { type: 'trip', id: c.trip.id }, scope: [...input.scope], readOnly, writeGrants: [...writeGrants], reauthenticatedAt: input.reauthenticatedAt, createdAt: c.now, expiresAt: input.expiresAt } };
}
