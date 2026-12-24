/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { context, members, privateTrip, sharedTrip, limitedTrip, NOW } from './fixtures.ts';
import type { AuthzContext, MaintenanceSession, McpGrant } from './types.ts';
import * as p from './policy.ts';
for (const name of [undefined, 'Pending', 'Suspended']) test(`A02 ${name ?? 'anonymous'} has no trip access`, () => {
  const c = context(name);
  for (const check of [p.canViewTripInList, p.canReadTripSummary, p.canEditItinerary, p.canVote, p.canUploadPhoto, p.canManageParticipants, p.canChangeVisibility, p.canDeleteOrReopenTrip, p.canCreateGroup]) assert.equal(check(c).allow, false);
  assert.equal(p.canReadTripField(c, 'name').allow, false);
});
test('A02 verified Google account without admitted member has no access; account suspension dominates Owner', () => {
  const owner = context('Owner');
  assert.equal(p.canReadTripSummary({ ...owner, member: undefined }).allow, false);
  assert.equal(p.canCreateGroup({ ...owner, account: { ...owner.account!, suspended: true } }).allow, false);
});
test('A05 甲乙丁己 collaborate and 丙庚 spectate; 戊 sees nothing', () => {
  for (const name of ['甲', '乙', '丁', '己']) { assert.ok(p.canEditItinerary(context(name)).allow); assert.ok(p.canReadTripField(context(name), 'expenses').allow); }
  for (const name of ['丙', '庚']) { assert.ok(p.canReadTripField(context(name), 'album').allow); assert.equal(p.canReadTripField(context(name), 'expenses').allow, false); assert.equal(p.canVote(context(name)).allow, false); }
  assert.equal(p.canViewTripInList(context('戊')).allow, false);
  assert.equal(p.canManageGroup(context('己'), sharedTrip.groupId).allow, false);
  assert.equal(p.canReadTripSummary(context('己', privateTrip)).allow, false);
});
test('A05 visibility changes and group exit immediately change spectator rights; independent participation survives', () => {
  for (const [visibility, visible, album] of [['private', false, false], ['limited', true, false], ['group_shared', true, true]] as const) {
    const c = context('庚', { ...sharedTrip, visibility });
    assert.equal(p.canViewTripInList(c).allow, visible); assert.equal(p.canReadTripField(c, 'album').allow, album);
    assert.equal(p.canReadTripSummary({ ...c, memberships: [] }).allow, false);
    assert.ok(p.canEditItinerary({ ...context('乙', { ...sharedTrip, visibility }), memberships: [] }).allow);
  }
  assert.ok(p.canReadTripSummary(context('丙', limitedTrip)).allow);
});
test('A05 allowlist excludes all sensitive and unknown fields even when group shared', () => {
  for (const field of ['booking_codes', 'ticket_urls', 'seats', 'expenses', 'private_notes', 'drafts', 'documents', 'new_unknown_field', 'vote_summary', 'shared_notes']) assert.equal(p.canReadTripField(context('丙'), field).allow, false, field);
  for (const field of ['booking_codes', 'ticket_urls', 'seats', 'private_notes', 'documents', 'new_unknown_field']) assert.equal(p.canReadTripField(context('甲'), field).allow, false);
});
test('A05 private docs require owner or explicit grant and participation; organizer has no implicit grant', () => {
  const doc = { tripId: sharedTrip.id, ownerMemberId: members[1].id, grantedMemberIds: [] };
  assert.equal(p.canReadPrivateDoc(context('甲'), doc).allow, false);
  assert.ok(p.canReadPrivateDoc(context('乙'), doc).allow);
  assert.ok(p.canReadPrivateDoc(context('丁'), { ...doc, grantedMemberIds: [members[3].id] }).allow);
  assert.equal(p.canReadPrivateDoc(context('丙'), { ...doc, grantedMemberIds: [members[2].id] }).allow, false);
});
test('A05 organizer removes others photos only with audit flag; own removal allowed', () => {
  assert.equal(p.canRemovePhoto(context('甲'), members[1].id).reason, 'audit_required');
  assert.equal(p.canRemovePhoto(context('甲'), members[1].id, true).auditRequired, true);
  assert.equal(p.canRemovePhoto(context('乙'), members[0].id, true).allow, false);
  assert.ok(p.canRemovePhoto(context('乙'), members[1].id).allow);
});
test('A06 only Owner appoints admins/creates groups; group membership needed even for Owner trip creation', () => {
  assert.ok(p.canAppointGroupAdmin(context('Owner'), context('丙').member!).allow);
  assert.equal(p.canAppointGroupAdmin(context('Admin'), context('丙').member!).allow, false);
  assert.equal(p.canCreateTripInGroup(context('Owner'), sharedTrip.groupId).allow, false);
  assert.ok(p.canCreateTripInGroup(context('丙'), sharedTrip.groupId).allow);
  assert.equal(p.canCreateTripInGroup(context('己'), sharedTrip.groupId).allow, false);
  assert.equal(p.canManageGroup(context('Admin'), 'demo-research').allow, false);
  assert.equal(p.canReadTripSummary(context('Admin', privateTrip)).allow, false);
});
test('A06 organizer invites existing platform cross-group participants only; cannot admit new platform users', () => {
  const target = { type: 'trip' as const, groupId: sharedTrip.groupId, tripId: sharedTrip.id };
  assert.equal(p.canInvite(context('甲'), target).allow, false);
  assert.ok(p.canInvite(context('甲'), target, false).allow);
  assert.ok(p.canInvite(context('Admin'), target).allow);
  assert.equal(p.canApproveApplication(context('甲'), target).allow, false);
  assert.equal(p.canManageGroup({ ...context('Admin'), memberships: context('Admin').memberships.map(g => ({ ...g, appointedByOwnerId: undefined })) }, sharedTrip.groupId).allow, false);
});
const session: MaintenanceSession = { id: 'demo-session', ownerAccountId: context('Owner').account!.id, reason: '示範修復', target: { type: 'trip', id: privateTrip.id }, scope: ['read_summary', 'read_field', 'read_private_doc', 'edit_itinerary'], readOnly: true, writeGrants: [], createdAt: '2027-01-10T11:59:00Z', reauthenticatedAt: '2027-01-10T11:58:00Z', expiresAt: '2027-01-10T12:10:00Z' };
const maintaining = (): AuthzContext => ({ ...context('Owner', privateTrip), maintenance: session });
test('A08 Owner denied private trip by default, maintenance requires exact target, reason, reauth and valid interval', () => {
  assert.equal(p.canReadTripSummary(context('Owner', privateTrip)).allow, false);
  assert.equal(p.canReadTripSummary(maintaining()).auditRequired, true);
  const variants = [{ reason: '' }, { target: { type: 'trip' as const, id: sharedTrip.id } }, { expiresAt: NOW }, { expiresAt: 'invalid' }, { endedAt: NOW }, { reauthenticatedAt: '2027-01-10T10:00:00Z' }, { reauthenticatedAt: '2027-01-10T12:05:00Z' }, { scope: [] }, { ownerAccountId: 'demo-other' }];
  for (const patch of variants) assert.equal(p.canReadTripSummary({ ...maintaining(), maintenance: { ...session, ...patch } }).allow, false);
  assert.equal(p.canReadTripSummary({ ...context('Admin', privateTrip), maintenance: { ...session, ownerAccountId: context('Admin').account!.id } }).allow, false);
});
test('A08 maintenance is read-only by default; individually scoped writes; lifecycle and suspension remain enforced', () => {
  assert.equal(p.canEditItinerary(maintaining()).allow, false);
  assert.equal(p.canEditItinerary({ ...maintaining(), maintenance: { ...session, readOnly: false } }).allow, false);
  const c = { ...maintaining(), maintenance: { ...session, readOnly: false, writeGrants: ['edit_itinerary' as const] } };
  assert.equal(p.canEditItinerary(c).reason, 'maintenance_write');
  assert.equal(p.canEditItinerary({ ...c, trip: { ...privateTrip, manualLifecycle: 'completed' } }).allow, false);
  assert.equal(p.canReadTripSummary({ ...c, account: { ...c.account!, suspended: true } }).allow, false);
  assert.equal(p.canReadTripSummary({ ...c, channel: 'mcp' }).allow, false);
});
const ownerParticipant = (): AuthzContext => { const c = context('Owner'); return { ...c, participants: [...c.participants, { tripId: sharedTrip.id, memberId: c.member!.id, kind: 'one_off' }] }; };
const grant: McpGrant = { id: 'demo-grant', createdByOwnerId: members[7].id, accountId: context('Owner').account!.id, tripId: sharedTrip.id, scopes: ['read_summary', 'read_planning', 'read_votes', 'add_draft', 'preview_import', 'apply_import'] };
const mcp = (c = ownerParticipant(), g = grant, request: p.McpRequest = { scope: 'read_summary' }) => p.effectiveMcpPermission(c, g, request, [members[7].id]);
test('C02 MCP intersects target, account, Owner-issued scope, current visibility, status and revocation on every retry', () => {
  assert.ok(mcp().allow);
  for (const patch of [{ tripId: 'demo-other' }, { accountId: 'demo-other' }, { createdByOwnerId: members[0].id }, { revokedAt: NOW }, { scopes: [] }, { expiresAt: NOW }]) assert.equal(mcp(ownerParticipant(), { ...grant, ...patch }).allow, false);
  const owner = context('Owner');
  const spectator = { ...owner, memberships: [...owner.memberships, { groupId: sharedTrip.groupId, memberId: owner.member!.id, role: 'member' as const }] }; 
  assert.ok(mcp(spectator, { ...grant, accountId: spectator.account!.id }).allow);
  assert.equal(mcp({ ...spectator, memberships: [] }, { ...grant, accountId: spectator.account!.id }).allow, false);
  assert.equal(mcp({ ...context('Owner'), participants: [], trip: privateTrip }, { ...grant, tripId: privateTrip.id }).allow, false);
});
test('C02 MCP tool scopes cannot widen fields; sensitive content, albums and documents excluded', () => {
  for (const field of ['expenses', 'album', 'documents', 'booking_codes', 'private_notes']) assert.equal(mcp(ownerParticipant(), grant, { scope: 'read_planning', field }).allow, false);
  assert.equal(mcp(ownerParticipant(), grant, { scope: 'read_summary', field: 'itinerary' }).allow, false);
  assert.equal(mcp(ownerParticipant(), grant, { scope: 'read_votes', field: 'itinerary' }).allow, false);
  assert.ok(mcp(ownerParticipant(), grant, { scope: 'read_votes' }).allow);
});
test('C02 AI safe draft allowed, official apply needs APP confirmation, existing official edits denied, wrap_up AI disabled', () => {
  assert.ok(mcp(ownerParticipant(), grant, { scope: 'add_draft' }).allow);
  assert.equal(mcp(ownerParticipant(), grant, { scope: 'apply_import' }).reason, 'confirmation_required');
  assert.ok(mcp(ownerParticipant(), grant, { scope: 'apply_import', confirmedInApp: true }).allow);
  assert.equal(mcp(ownerParticipant(), grant, { scope: 'apply_import', confirmedInApp: true, existingOfficialItem: true }).allow, false);
  for (const scope of ['add_draft', 'apply_import', 'preview_import'] as const) assert.equal(mcp({ ...ownerParticipant(), trip: { ...sharedTrip, manualLifecycle: 'wrap_up' } }, grant, { scope, confirmedInApp: true }).allow, false);
});
test('A08 C02 MCP never inherits maintenance, even for Owner-created grant', () => {
  const c = maintaining();
  assert.equal(mcp(c, { ...grant, accountId: c.account!.id, tripId: privateTrip.id }).allow, false);
  assert.equal(p.canManageParticipants({ ...context('甲'), channel: 'mcp' }).allow, false);
});

test('A08 maintenance constructor defaults read-only and validates human Owner/reauth/reason/scope', () => {
  const c = maintaining();
  const input = { id: 'demo-new-session', reason: '示範', scope: ['read_summary' as const], expiresAt: session.expiresAt, reauthenticatedAt: session.reauthenticatedAt };
  const created = p.createMaintenanceSession(c, input); assert.ok(created.ok); assert.equal(created.session.readOnly, true); assert.deepEqual(created.session.writeGrants, []);
  assert.equal(p.createMaintenanceSession({ ...c, channel: 'mcp' }, input).ok, false);
  assert.equal(p.createMaintenanceSession(context('Admin'), input).ok, false);
  assert.equal(p.createMaintenanceSession(c, { ...input, reason: '' }).ok, false);
  assert.equal(p.createMaintenanceSession(c, { ...input, writeGrants: ['edit_itinerary'] }).ok, false);
});
test('C02 first MCP connection is Owner-only even if a grant names an ordinary member', () => {
  assert.equal(mcp(context('甲'), { ...grant, accountId: context('甲').account!.id }).reason, 'owner_required');
});
test('A02 unverified account never inherits active binding permissions', () => {
  const c = context('甲');
  assert.equal(p.canReadTripSummary({ ...c, account: { ...c.account!, emailVerified: false } }).allow, false);
});
test('A02 suspension, archival and unbound status override existing participation and group rights', () => {
  const c = context('甲');
  for (const status of ['suspended', 'archived', 'unbound'] as const) {
    const inactive = { ...c, member: { ...c.member!, status } };
    for (const check of [p.canViewTripInList, p.canReadTripSummary, p.canEditItinerary, p.canVote, p.canUploadPhoto, p.canManageParticipants, p.canChangeVisibility, p.canDeleteOrReopenTrip]) assert.equal(check(inactive).allow, false, `${status}/${check.name}`);
  }
});

test('legacy group co-editing is an explicit compatibility flag, never a participant or private-doc grant', () => {
  const legacy = context('丙', { ...sharedTrip, legacyGroupEdit: true, legacySnapshotMemberIds: [context('丙').member!.id] });
  assert.equal(p.isParticipant(legacy), false);
  assert.equal(p.canEditItinerary(legacy).allow, true);
  assert.equal(p.canReadTripField(legacy, 'expenses').allow, true);
  assert.equal(p.canManageParticipants(legacy).allow, false);
  assert.equal(p.canEditItinerary({ ...legacy, memberships: [] }).allow, false);
  assert.equal(p.canEditItinerary({ ...legacy, trip: { ...legacy.trip, visibility: 'private' } }).allow, false);
  assert.equal(p.canEditItinerary({ ...legacy, member: { ...legacy.member!, status: 'suspended' } }).allow, false);
  assert.equal(p.canEditItinerary(context('丙')).allow, false);
});

test('R6 later joiners and unbound admin appointments are denied', () => {
 const c = context('丙', { ...sharedTrip, legacyGroupEdit: true, legacySnapshotMemberIds: [] });
 assert.equal(p.canEditItinerary(c).allow, false);
 assert.equal(p.canReadTripField(c, 'expenses').allow, false);
 const target = { ...context('丙').member!, status: 'unbound' as const, accountId: undefined };
 assert.equal(p.canAppointGroupAdmin(context('Owner'), target).allow, false);
 assert.equal(p.canBindMember(context('Owner'), {...target, platformRole:'owner'}, [], sharedTrip.groupId).allow, false);
 assert.equal(p.canBindMember(context('Owner'), {...target, platformRole:'owner'}, [], sharedTrip.groupId, true).allow, true);
});
