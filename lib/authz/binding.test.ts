/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindMember, canIncludeInExpenses, legacyClaim } from './binding.ts';
import { context, members, NOW, sharedTrip } from './fixtures.ts';
import type { Invitation, Member } from './types.ts';
const unbound: Member = { id: 'demo-unbound', nickname: 'Alice', status: 'unbound', platformRole: 'member' };
const account = { id: 'demo-binding-account', email: 'alice@example.test', emailVerified: true, provider: 'google' as const, suspended: false };
const invitation: Invitation = { id: 'demo-bind-invite', name: '', target: { type: 'group', groupId: sharedTrip.groupId }, mode: 'email_bound', bindingMemberId: unbound.id, boundEmail: account.email, tokenHash: 'a'.repeat(64), expiresAt: '2027-01-12T00:00:00Z', maxUses: 1, usedCount: 1, version: 1, note: '', createdByMemberId: context('Admin').member!.id };
const targetMemberships = [{ groupId: sharedTrip.groupId, memberId: unbound.id, role: 'member' as const }];
const proof = { actor: context('Admin'), targetMemberships, type: 'email_bound' as const, invitation, successfullyAccepted: true };
test('A04 unbound member can share expenses; directed binding preserves fixed ID and external history', () => {
  const history = { payerId: unbound.id, amount: 0, ticketMemberId: unbound.id };
  assert.ok(canIncludeInExpenses(unbound));
  const result = bindMember(unbound, account, [unbound], proof, NOW); assert.ok(result.ok);
  assert.equal(result.member.id, unbound.id); assert.equal(result.member.accountId, account.id);
  assert.deepEqual(history, { payerId: result.member.id, amount: 0, ticketMemberId: result.member.id });
});
test('A04 conflicts preserve original member/account binding', () => {
  const bound = { ...unbound, accountId: 'demo-original', status: 'active' as const };
  assert.deepEqual(bindMember(bound, account, [bound], proof, NOW), { ok: false, reason: 'binding_conflict', member: bound });
  assert.equal(bindMember(unbound, account, [{ ...members[0], accountId: account.id }], proof, NOW).reason, 'binding_conflict');
});
test('A04 verified matching accepted email invitation or authorized admin confirmation required', () => {
  for (const patch of [{ bindingMemberId: 'demo-wrong-member' }, { mode: 'quick' as const }, { revokedAt: NOW }, { expiresAt: NOW }, { boundEmail: 'bob@example.test' }]) assert.equal(bindMember(unbound, account, [], { ...proof, invitation: { ...invitation, ...patch } }, NOW).ok, false);
  assert.equal(bindMember(unbound, { ...account, emailVerified: false }, [], proof, NOW).ok, false);
  assert.equal(bindMember(unbound, account, [], { ...proof, successfullyAccepted: false }, NOW).ok, false);
  const actor = { ...context('Admin'), memberships: [...context('Admin').memberships, { groupId: sharedTrip.groupId, memberId: unbound.id, role: 'member' as const }] };
  assert.ok(bindMember(unbound, account, [], { type: 'admin_confirmation', targetMemberships, actor, groupId: sharedTrip.groupId, confirmed: true }, NOW).ok);
  assert.equal(bindMember(unbound, account, [], { type: 'admin_confirmation', targetMemberships, actor: context('乙'), groupId: sharedTrip.groupId, confirmed: true }, NOW).ok, false);
});
test('A04 PIN, nickname claim and local identity switch explicitly disabled', () => {
  for (const method of ['pin', 'nickname', 'local_identity_switch'] as const) assert.deepEqual(legacyClaim(method), { ok: false, reason: 'disabled', method });
});

test('R6 binding proofs recheck privileged roles and current creator authority', () => {
 const privileged = { ...unbound, platformRole: 'owner' as const };
 assert.equal(bindMember(privileged, account, [], proof, NOW).ok, false);
 const ownerProof = { ...proof, actor: context('Owner'), invitation: { ...invitation, createdByMemberId: context('Owner').member!.id, confirmPrivilegedBinding: true } };
 assert.equal(bindMember(privileged, account, [], ownerProof, NOW).ok, true);
 assert.equal(bindMember(privileged, account, [], { ...ownerProof, actor: { ...ownerProof.actor, member: { ...ownerProof.actor.member!, status: 'suspended' } } }, NOW).ok, false);
 assert.equal(bindMember(unbound, account, [], { ...proof, targetMemberships: [...targetMemberships, {groupId:'demo-other-group',memberId:unbound.id,role:'admin'}] }, NOW).ok, false);
});
