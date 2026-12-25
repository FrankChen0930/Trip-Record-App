import * as policy from '../authz/policy.ts';
import type { AuthzContext, PrivateDocument, TripAction } from '../authz/types.ts';
import type { RequestContext } from './context.ts';
import { ServerDataError, uuid } from './errors.ts';
export interface ActionResource { field?: string; resourceId?: string }
interface ResolvedResource { field?: string; ownerMemberId?: string; document?: PrivateDocument; auditConfirmed?: boolean }
function decide(c: AuthzContext, action: TripAction, r: ResolvedResource): policy.Decision {
  switch (action) {
    case 'view_list': return policy.canViewTripInList(c);
    case 'read_summary': return policy.canReadTripSummary(c);
    case 'read_field': return policy.canReadTripField(c, r.field ?? '');
    case 'edit_itinerary': return policy.canEditItinerary(c);
    case 'edit_places': return policy.canEditPlaces(c);
    case 'edit_expenses': return policy.canEditSharedExpenses(c, r.ownerMemberId ?? '');
    case 'vote': return policy.canVote(c);
    case 'upload_photo': return policy.canUploadPhoto(c);
    case 'remove_photo': return policy.canRemovePhoto(c, r.ownerMemberId ?? '', !!r.auditConfirmed);
    case 'edit_journal': return policy.canEditJournal(c);
    case 'ai_add': return policy.canAddAiContent(c);
    case 'manage_participants': return policy.canManageParticipants(c);
    case 'change_visibility': return policy.canChangeVisibility(c);
    case 'delete_reopen': return policy.canDeleteOrReopenTrip(c);
    case 'read_private_doc': return r.document ? policy.canReadPrivateDoc(c, r.document) : { allow: false, reason: 'document_grant_required' };
    default: return { allow: false, reason: 'not_related' };
  }
}
/** Reload actor + relations on every call. Hidden and missing trips share the same 404. */
export async function authorizeTripAction(ctx: RequestContext, tripId: string, action: TripAction, resource: ActionResource = {}) {
  uuid(tripId);
  // Future MCP adapter must also intersect explicit OAuth grants via effectiveMcpPermission.
  if (ctx.channel === 'mcp') throw new ServerDataError('MCP_GRANT_REQUIRED', 403);
  const actor = await ctx.repository.actor(ctx.userId, ctx.memberId);
  if (!actor) throw new ServerDataError('MEMBER_REQUIRED', 403);
  const base = { ...actor, now: ctx.now(), channel: ctx.channel };
  // Reject inactive identities before loading any trip facts.
  if (!policy.platformAccess(base as AuthzContext).allow) throw new ServerDataError('MEMBER_REQUIRED', 403);
  const facts = await ctx.repository.trip(actor, tripId);
  if (!facts || facts.trip.id !== tripId) throw new ServerDataError('NOT_FOUND', 404);
  const c: AuthzContext = { ...base, ...facts, maintenance: ctx.maintenance };
  const resolved: ResolvedResource = { field: resource.field };
  const kind = action === 'remove_photo' ? 'photo' : action === 'edit_expenses' ? 'expense' : action === 'read_private_doc' ? 'document' : undefined;
  if (kind) {
    if (!resource.resourceId) throw new ServerDataError('NOT_FOUND', 404);
    uuid(resource.resourceId);
    const row = await ctx.repository.resource(actor, kind, resource.resourceId);
    if (!row || row.tripId !== tripId || row.id !== resource.resourceId || row.kind !== kind) throw new ServerDataError('NOT_FOUND', 404);
    resolved.ownerMemberId = row.ownerMemberId;
    resolved.document = { tripId: row.tripId, ownerMemberId: row.ownerMemberId, grantedMemberIds: row.grantedMemberIds ?? [] };
    resolved.auditConfirmed = !!ctx.audit;
  }
  const decision = decide(c, action, resolved);
  if (!decision.allow) {
    if (!policy.canViewTripInList(c).allow) throw new ServerDataError('NOT_FOUND', 404);
    throw new ServerDataError('FORBIDDEN', 403);
  }
  if (decision.auditRequired) {
    if (!ctx.audit) throw new ServerDataError('AUDIT_REQUIRED', 403);
    await ctx.audit({ action, tripId, sessionId: c.maintenance?.id ?? '' });
  }
  return { actor, trip: facts.trip, decision };
}
