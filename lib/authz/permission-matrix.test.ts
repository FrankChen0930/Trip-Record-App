/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PERMISSION_MATRIX, MATRIX_ACTIONS, MATRIX_RELATIONSHIPS, MATRIX_LIFECYCLE_LOCKS } from './permission-matrix.ts';
import type { MatrixAction, MatrixRelationship } from './permission-matrix.ts';
import type { AuthzContext, Lifecycle, Visibility } from './types.ts';
import { context, NOW } from './fixtures.ts';
import * as p from './policy.ts';
const names: Record<MatrixRelationship, string | undefined> = { organizer: '甲', participant: '乙', cross_group: '丁', one_off: '己', spectator: '丙', late_joiner: '庚', outsider: '戊', group_admin: 'Admin', owner: 'Owner', suspended: 'Suspended', pending: 'Pending', unbound: 'Pending', anonymous: undefined };
function actual(c: AuthzContext, action: MatrixAction) {
  const functions = {
    list: () => p.canViewTripInList(c), summary: () => p.canReadTripSummary(c), published: () => p.canReadTripField(c, 'published_itinerary'), expenses: () => p.canReadTripField(c, 'expenses'),
    itinerary: () => p.canEditItinerary(c), places: () => p.canEditPlaces(c), vote: () => p.canVote(c), upload: () => p.canUploadPhoto(c), journal: () => p.canEditJournal(c),
    remove_own: () => p.canRemovePhoto(c, c.member?.id ?? ''), remove_others: () => p.canRemovePhoto(c, 'demo-other', true),
    participants: () => p.canManageParticipants(c), visibility: () => p.canChangeVisibility(c), delete_reopen: () => p.canDeleteOrReopenTrip(c),
    doc_own: () => p.canReadPrivateDoc(c, { tripId: c.trip.id, ownerMemberId: c.member?.id ?? '', grantedMemberIds: [] }),
    manage_group: () => p.canManageGroup(c, c.trip.groupId), create_group: () => p.canCreateGroup(c), appoint_admin: () => p.canAppointGroupAdmin(c, context('丙').member!), create_trip: () => p.canCreateTripInGroup(c, c.trip.groupId),
  };
  return functions[action]().allow;
}
for (const relationship of MATRIX_RELATIONSHIPS) for (const visibility of ['private', 'limited', 'group_shared'] as Visibility[]) for (const lifecycle of ['planning', 'traveling', 'wrap_up', 'completed', 'archived'] as Lifecycle[]) {
  test(`A05 A06 A10 matrix ${relationship}/${visibility}/${lifecycle}`, () => {
    let c = context(names[relationship]);
    c = { ...c, trip: { ...c.trip, visibility, lifecycle, ...(lifecycle === 'completed' || lifecycle === 'archived' || lifecycle === 'wrap_up' ? { manualLifecycle: lifecycle } : {}) }, now: lifecycle === 'traveling' ? '2027-01-16T12:00:00Z' : NOW };
    if (relationship === 'unbound') c = { ...c, account: undefined, member: { ...c.member!, accountId: undefined } };
    for (const action of MATRIX_ACTIONS) {
      const rule = PERMISSION_MATRIX[relationship][action];
      let expected = rule !== 'deny';
      if (rule === 'spectator_summary') expected = visibility !== 'private';
      if (rule === 'spectator_shared') expected = visibility === 'group_shared';
      if ((MATRIX_LIFECYCLE_LOCKS[lifecycle] as readonly string[]).includes(action)) expected = false;
      assert.equal(actual(c, action), expected, `${relationship}/${visibility}/${lifecycle}/${action}: ${rule}`);
    }
  });
}
