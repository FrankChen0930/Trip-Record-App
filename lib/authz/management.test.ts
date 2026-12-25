import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAddExistingGroupMember } from './management.ts';
import { canCreateTripInGroup, canManageGroup, createMaintenanceSession } from './policy.ts';
import { context, groups, members } from './fixtures.ts';
test('existing members: scoped admin/owner only; no self, role escalation, unbound, inactive or invisible discovery', () => {
  const admin = context('Admin'), group = groups[0].id;
  assert.equal(canAddExistingGroupMember(admin, group, members[1], true).allow, true);
  for (const name of ['甲', '乙', '丁', '己', '戊', 'Suspended', 'Pending']) assert.equal(canAddExistingGroupMember(context(name), group, members[1], true).allow, false);
  assert.equal(canAddExistingGroupMember(admin, groups[1].id, members[1], true).allow, false);
  assert.equal(canAddExistingGroupMember(admin, group, admin.member!, true).allow, false);
  for (const role of ['admin', 'owner']) assert.equal(canAddExistingGroupMember(context('Owner'), group, members[1], true, role).allow, false);
  assert.equal(canAddExistingGroupMember(admin, group, members[1], false).allow, false);
  for (const status of ['unbound', 'suspended', 'archived'] as const) assert.equal(canAddExistingGroupMember(admin, group, { ...members[1], status }, true).allow, false);
  assert.equal(canAddExistingGroupMember({ ...admin, channel: 'mcp' }, group, members[1], true).allow, false);
});
test('trip-only participant cannot gain group management/create-trip; maintenance duration is bounded', () => {
  for (const g of groups) { assert.equal(canManageGroup(context('己'), g.id).allow, false); assert.equal(canCreateTripInGroup(context('己'), g.id).allow, false); }
  const c = context('Owner');
  assert.equal(createMaintenanceSession(c, { id: 'demo-session', reason: '合成原因', scope: ['read_summary'], reauthenticatedAt: c.now, expiresAt: '2027-01-10T13:00:00Z' }).ok, false);
});
