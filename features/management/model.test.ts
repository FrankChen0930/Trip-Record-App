import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canManage, canManageGroup, canRemoveGroupMember, invitationState, memberStatusLabel, membershipFlag } from './model.ts';
import type { CurrentMembership } from '../memberships/api.ts';
const admin: CurrentMembership = { id: 'demo-admin', nickname: '星河', status: 'active', platformRole: 'member', groups: [{ groupId: 'demo-a', role: 'admin' }, { groupId: 'demo-b', role: 'member' }] };
test('management requires active trusted membership and scopes each group', () => {
  assert.equal(canManage(null), false);
  assert.equal(canManage({ ...admin, groups: [] }), false);
  for (const status of ['unbound', 'suspended', 'archived'] as const) assert.equal(canManage({ ...admin, platformRole: 'owner', status }), false);
  assert.equal(canManageGroup(admin, 'demo-a'), true);
  assert.equal(canManageGroup(admin, 'demo-b'), false);
  assert.equal(canManageGroup({ ...admin, platformRole: 'owner' }, 'demo-b'), true);
});
test('group admins cannot remove admins or themselves via ordinary member actions', () => {
  assert.equal(canRemoveGroupMember(admin, 'demo-a', 'demo-other', 'member'), true);
  assert.equal(canRemoveGroupMember(admin, 'demo-a', 'demo-other', 'admin'), false);
  assert.equal(canRemoveGroupMember(admin, 'demo-a', admin.id, 'member'), false);
  assert.equal(canRemoveGroupMember(admin, 'demo-b', 'demo-other', 'member'), false);
});
test('revocation takes priority over expiration and full seats', () => {
  const invite = { revokedAt: null, expiresAt: '2027-01-01T00:00:00Z', usedCount: 1, maxUses: 10 };
  const state = (overrides = {}) => invitationState({ ...invite, ...overrides } as Parameters<typeof invitationState>[0], Date.parse('2026-12-25'));
  assert.equal(state(), '有效'); assert.equal(state({ usedCount: 10 }), '已額滿');
  assert.equal(state({ expiresAt: '2026-01-01' }), '已過期');
  assert.equal(state({ revokedAt: '2026-01-01', expiresAt: '2026-01-01' }), '已撤銷');
});

test('flag defaults off and only explicit 1 enables it', () => {
  for (const value of [undefined, '', '0', 'true', ' 1']) assert.equal(membershipFlag(value), false);
  assert.equal(membershipFlag('1'), true);
});
test('bound accounts are never assumed active and current statuses keep exact labels', () => {
  assert.equal(memberStatusLabel({ id: 'demo-other', user_id: 'demo-account' }, admin), '狀態尚未提供');
  assert.equal(memberStatusLabel({ id: 'demo-other', user_id: null }, admin), '未綁定');
  for (const [status, label] of [['active', '使用中'], ['suspended', '已停權'], ['archived', '已封存'], ['unbound', '未綁定']] as const) {
    assert.equal(memberStatusLabel({ id: admin.id, user_id: 'demo-account' }, { ...admin, status }), label);
  }
});
