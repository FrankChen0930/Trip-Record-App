/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Invitation, InviteApplication, InviteMode, InviteTarget } from './types.ts';
import { context, groups, sharedTrip, privateTrip, limitedTrip, members, NOW } from './fixtures.ts';
import { acceptInvitation, approveApplication, batchApproveApplications, createInvitation, generateInviteToken, hashToken, previewInvitation, revokeInvitation, transitionApplication } from './invitation.ts';
import type { InviteIdentity, JoinState } from './invitation.ts';
const snapshot = { groups, trips: [sharedTrip, privateTrip, limitedTrip] };
const state: JoinState = { ...snapshot, memberships: [], participants: [], receipts: [], applications: [], members: [] };
const identity: InviteIdentity = { account: { id: 'demo-new-account', email: 'alice@example.test', emailVerified: true, provider: 'google', suspended: false }, member: { id: 'demo-new-member', nickname: 'Alice', status: 'unbound', platformRole: 'member' }, explicitAccept: true };
const targets: InviteTarget[] = [{ type: 'group', groupId: sharedTrip.groupId }, { type: 'group_trip', groupId: sharedTrip.groupId, tripId: sharedTrip.id }, { type: 'trip', groupId: sharedTrip.groupId, tripId: sharedTrip.id }];
function invite(target = targets[0], mode: InviteMode = 'quick', patch: Partial<Invitation> = {}): Invitation {
  const result = createInvitation(context('Admin'), { id: 'demo-invite', target, mode, tokenHash: 'a'.repeat(64), boundEmail: identity.account.email }, snapshot);
  assert.ok(result.ok);
  return { ...result.value, ...patch };
}
function application(i: Invitation, who = identity, id = 'demo-application'): InviteApplication { return { id, invitationId: i.id, accountId: who.account.id, memberId: who.member.id, status: 'pending', createdAt: NOW }; }
for (const target of targets) for (const mode of ['quick', 'review', 'email_bound'] as const) test(`A03 ${target.type} × ${mode}: preview, accept, review and atomic relation intent`, () => {
  const i = invite(target, mode);
  assert.equal(previewInvitation(i, NOW).available, true);
  assert.equal(i.usedCount, 0);
  const original = JSON.stringify({ i, identity, state });
  const result = acceptInvitation(i, identity, state, NOW, 'demo-app');
  assert.ok(result.ok);
  let change = result.value;
  if (mode === 'review') {
    assert.equal(change.kind, 'pending'); assert.equal(change.conditionalUpdate, undefined); assert.equal(change.membership, undefined); assert.equal(change.participant, undefined);
    const approved = approveApplication(context('Admin'), i, change.application!, identity, state); assert.ok(approved.ok); change = approved.value;
    assert.equal(change.application?.status, 'approved');
  }
  assert.equal(!!change.membership, target.type !== 'trip');
  assert.equal(!!change.participant, target.type !== 'group');
  assert.equal(change.membership?.role ?? 'member', 'member');
  assert.equal(change.conditionalUpdate?.expectedUsedCount, 0);
  assert.equal(change.conditionalUpdate?.expectedVersion, 0);
  assert.equal(change.conditionalUpdate?.nextUsedCount, 1);
  assert.equal(change.activateMember?.memberId, identity.member.id);
  assert.equal(JSON.stringify({ i, identity, state }), original);
});
test('A03 review / 7 days / 10 seats are defaults; email-bound exactly one; raw token absent', () => {
  const result = createInvitation(context('Admin'), { id: 'demo', target: targets[0], tokenHash: 'b'.repeat(64) }, snapshot);
  assert.ok(result.ok); assert.equal(result.value.mode, 'review'); assert.equal(result.value.maxUses, 10);
  assert.equal(Date.parse(result.value.expiresAt) - Date.parse(NOW), 7 * 86400_000);
  assert.equal(invite(targets[0], 'email_bound').maxUses, 1);
  assert.equal('token' in result.value, false);
});
test('A03 rejects admin grants, bad hashes, invalid limits, dates, modes and target mismatches', () => {
  const base = { id: 'demo', target: targets[0], tokenHash: 'a'.repeat(64) };
  for (const patch of [{ platformRole: 'owner' }, { groupRole: 'admin' }, { tokenHash: 'raw' }, { maxUses: 0 }, { maxUses: 1.5 }, { expiresAt: NOW }, { mode: 'email_bound' as const, boundEmail: 'wrong', maxUses: 2 }]) assert.equal(createInvitation(context('Admin'), { ...base, ...patch }, snapshot).ok, false);
  assert.equal(createInvitation(context('Admin'), { ...base, target: { type: 'group_trip', groupId: 'demo-research', tripId: sharedTrip.id } }, snapshot).ok, false);
  assert.equal(createInvitation(context('甲'), base, snapshot).ok, false);
});
for (const target of targets) for (const mode of ['quick', 'review', 'email_bound'] as const) test(`A03 ${target.type}/${mode}: expired, revoked, full, unverified and no consent denied`, () => {
  for (const patch of [{ expiresAt: NOW }, { revokedAt: NOW }, { usedCount: mode === 'email_bound' ? 1 : 10 }]) assert.equal(acceptInvitation(invite(target, mode, patch), identity, state, NOW, 'demo-app').ok, false);
  for (const who of [{ ...identity, explicitAccept: false }, { ...identity, account: { ...identity.account, emailVerified: false } }, { ...identity, account: { ...identity.account, provider: 'email' as const } }, { ...identity, account: { ...identity.account, suspended: true } }]) assert.equal(acceptInvitation(invite(target, mode), who, state, NOW, 'demo-app').ok, false);
});
test('A03 email binding compares verified normalized email, wrong email refused, preview discloses no email/hash/note', () => {
  const i = invite(targets[0], 'email_bound');
  assert.equal(acceptInvitation(i, { ...identity, account: { ...identity.account, email: 'bob@example.test' } }, state, NOW, 'demo-app').ok, false);
  assert.ok(acceptInvitation(i, { ...identity, account: { ...identity.account, email: ' ALICE@EXAMPLE.TEST ' } }, state, NOW, 'demo-app').ok);
  assert.deepEqual(Object.keys(previewInvitation(i, NOW)).sort(), ['available', 'mode', 'reason']);
});
test('A03 idempotent repeat join has no writes or double count even when seats are full', () => {
  const i = invite(targets[1]);
  const result = acceptInvitation(i, identity, state, NOW, 'demo-app'); assert.ok(result.ok);
  const change = result.value;
  const joined = { ...state, receipts: [change.receipt!], memberships: [change.membership!], participants: [change.participant!] };
  const again = acceptInvitation({ ...i, usedCount: i.maxUses }, identity, joined, NOW, 'demo-app');
  assert.deepEqual(again, { ok: true, value: { kind: 'already_joined' } });
  const activeIdentity = { ...identity, member: { ...identity.member, status: 'active' as const, accountId: identity.account.id } };
  assert.deepEqual(acceptInvitation(i, activeIdentity, { ...joined, receipts: [] }, NOW, 'demo-app'), again);
  // A past receipt never silently reinstates independently revoked relations.
  assert.deepEqual(acceptInvitation(i, identity, { ...state, receipts: joined.receipts }, NOW, 'demo-app'), again);
});
test('A03 repeat review returns same pending application without consuming a seat', () => {
  const i = invite(targets[0], 'review'), a = application(i);
  const result = acceptInvitation(i, identity, { ...state, applications: [a] }, NOW, 'demo-other'); assert.ok(result.ok);
  assert.equal(result.value.application!.id, a.id); assert.equal(result.value.conditionalUpdate, undefined);
  assert.equal(identity.member.status, 'unbound');
});
test('A03 approval rechecks expiry/revocation/seats/approver/target/identity and application status', () => {
  const i = invite(targets[1], 'review'), a = application(i);
  for (const patch of [{ expiresAt: NOW }, { revokedAt: NOW }, { usedCount: 10 }]) assert.equal(approveApplication(context('Admin'), { ...i, ...patch }, a, identity, state).ok, false);
  assert.equal(approveApplication(context('甲'), i, a, identity, state).ok, false);
  assert.equal(approveApplication({ ...context('Admin'), memberships: [] }, i, a, identity, state).ok, false);
  assert.equal(approveApplication(context('Admin'), i, a, identity, { ...state, trips: [] }).ok, false);
  assert.equal(approveApplication(context('Admin'), i, { ...a, status: 'withdrawn' }, identity, state).ok, false);
  assert.equal(approveApplication(context('Admin'), i, { ...a, memberId: 'demo-other' }, identity, state).ok, false);
  assert.equal(approveApplication(context('Admin'), i, a, { ...identity, account: { ...identity.account, suspended: true } }, state).ok, false);
});
test('A03 last-seat CAS gives both racers same expected version; only first can persist; batch returns per-item results', () => {
  const i = invite(targets[1], 'review', { maxUses: 1 });
  const bob = { ...identity, account: { ...identity.account, id: 'demo-bob-account', email: 'bob@example.test' }, member: { ...identity.member, id: 'demo-bob-member' } };
  const a = application(i), b = application(i, bob, 'demo-app-bob');
  const first = approveApplication(context('Admin'), i, a, identity, state), second = approveApplication(context('Admin'), i, b, bob, state);
  assert.ok(first.ok && second.ok);
  assert.equal(first.value.conditionalUpdate!.expectedVersion, second.value.conditionalUpdate!.expectedVersion);
  let count = 0, version = 0;
  const persisted = [first, second].filter(r => { const intent = r.value.conditionalUpdate!; if (intent.expectedVersion !== version || intent.expectedUsedCount !== count) return false; count = intent.nextUsedCount; version = intent.nextVersion; return true; });
  assert.equal(persisted.length, 1); assert.equal(count, 1);
  const batch = batchApproveApplications(context('Admin'), i, [{ application: a, identity }, { application: b, identity: bob }], state);
  assert.ok(batch[0].result.ok); assert.deepEqual(batch[1].result, { ok: false, reason: 'full' });
});
test('A03 revoke blocks accepts and pending approvals without touching established relations', () => {
  const i = invite(targets[0], 'review'), a = application(i), original = JSON.stringify(state);
  const revoked = revokeInvitation(context('Admin'), i); assert.ok(revoked.ok);
  assert.equal(acceptInvitation(revoked.value, identity, state, NOW, 'demo-app').ok, false);
  assert.equal(approveApplication(context('Admin'), revoked.value, a, identity, state).ok, false);
  assert.equal(revokeInvitation(context('甲'), i).ok, false);
  assert.equal(JSON.stringify(state), original);
});
test('A03 application reject, expiry and withdrawal are explicit terminal transitions', () => {
  const i = invite(targets[0], 'review'), a = application(i);
  assert.ok(transitionApplication(a, 'rejected', context('Admin'), i).ok);
  assert.equal(transitionApplication(a, 'expired', context('Admin'), i).ok, false);
  assert.ok(transitionApplication(a, 'expired', { ...context('Admin'), now: i.expiresAt }, i).ok);
  assert.equal(transitionApplication(a, 'withdrawn', context('甲'), i).ok, false);
  assert.ok(transitionApplication(a, 'withdrawn', { ...context('Pending'), account: identity.account, member: { ...identity.member, accountId: identity.account.id } }, i).ok);
  assert.ok(transitionApplication(a, 'withdrawn', { ...context('乙'), account: identity.account, member: { ...identity.member, status: 'active', accountId: identity.account.id } }, i).ok);
  assert.equal(transitionApplication({ ...a, status: 'approved' }, 'rejected', context('Admin'), i).ok, false);
});
test('A04 invitations cannot rebind account or claim legacy unbound member through quick/review', () => {
  assert.equal(acceptInvitation(invite(), identity, { ...state, members: [{ ...members[0], accountId: identity.account.id }] }, NOW, 'demo-app').ok, false);
  assert.equal(acceptInvitation(invite(), identity, { ...state, members: [identity.member] }, NOW, 'demo-app').ok, false);
  assert.ok(acceptInvitation(invite(targets[0], 'email_bound', { bindingMemberId: identity.member.id }), identity, { ...state, bindingCreator: context('Admin'), members: [identity.member], memberships: [{groupId: sharedTrip.groupId, memberId:identity.member.id,role:'member'}] }, NOW, 'demo-app').ok);
});
test('A03 tokens use injectable 32-byte CSPRNG and SHA-256 digest only', async () => {
  const raw = generateInviteToken(bytes => bytes.fill(7));
  assert.equal(raw, '07'.repeat(32));
  assert.match(generateInviteToken(), /^[a-f0-9]{64}$/);
  assert.equal(await hashToken('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.notEqual(await hashToken(raw), raw);
  assert.throws(() => generateInviteToken(() => new Uint8Array(1)), /invalid_rng_length/);
});
test('A06 organizer can invite one designated admitted account cross-group without granting new platform eligibility', () => {
  const existing = context('丁');
  const created = createInvitation(context('甲'), { id: 'demo-existing-invite', target: targets[2], mode: 'quick', tokenHash: 'c'.repeat(64), existingAccountId: existing.account!.id }, snapshot);
  assert.ok(created.ok);
  const who: InviteIdentity = { account: existing.account!, member: existing.member!, explicitAccept: true };
  assert.ok(acceptInvitation(created.value, who, { ...state, members }, NOW, 'demo-app').ok);
  assert.equal(acceptInvitation(created.value, identity, state, NOW, 'demo-app').ok, false);
  assert.equal(acceptInvitation(created.value, { ...who, member: { ...who.member, status: 'unbound' } }, { ...state, members }, NOW, 'demo-app').ok, false);
});
test('A02 A03 existing active member applying to another group keeps original qualification', () => {
  const c = context('丁'), target = targets[0], i = invite(target, 'review');
  const who: InviteIdentity = { account: c.account!, member: c.member!, explicitAccept: true };
  const current = { ...state, members, memberships: c.memberships, participants: c.participants };
  const result = acceptInvitation(i, who, current, NOW, 'demo-second-group-app'); assert.ok(result.ok);
  assert.equal(result.value.kind, 'pending'); assert.equal(result.value.activateMember, undefined);
  assert.equal(c.member!.status, 'active');
  assert.ok(c.memberships.some(m => m.memberId === c.member!.id && m.groupId === 'demo-research'));
});

test('A04 directed binding activates legacy member even when their target group relation already exists', () => {
  const i = invite(targets[0], 'email_bound', { bindingMemberId: identity.member.id });
  const legacy = { ...state, bindingCreator: context('Admin'), members: [identity.member], memberships: [{ groupId: i.target.groupId, memberId: identity.member.id, role: 'member' as const }] };
  const result = acceptInvitation(i, identity, legacy, NOW, 'demo-app'); assert.ok(result.ok);
  assert.equal(result.value.kind, 'joined'); assert.equal(result.value.membership, undefined);
  assert.deepEqual(result.value.activateMember, { memberId: identity.member.id, accountId: identity.account.id });
  assert.equal(result.value.conditionalUpdate!.nextUsedCount, 1);
});

test('R6 invitation binding validates target roles at create and accept', () => {
 const target = { ...identity.member, platformRole: 'owner' as const };
 const input = { id:'demo-binding',target:targets[0],mode:'email_bound' as const,bindingMemberId:target.id,boundEmail:identity.account.email,tokenHash:'a'.repeat(64) };
 const current = {...snapshot,members:[target],memberships:[]};
 assert.equal(createInvitation(context('Admin'),input,current).ok,false);
 assert.equal(createInvitation(context('Owner'),input,current).ok,false);
 const created=createInvitation(context('Owner'),{...input,confirmPrivilegedBinding:true},current); assert.ok(created.ok);
 const who={...identity,member:target};
 assert.equal(acceptInvitation(created.value,who,{...state,members:[target],bindingCreator:context('Owner')},NOW,'demo-app').ok,true);
 assert.equal(acceptInvitation(created.value,who,{...state,members:[target],bindingCreator:context('Admin')},NOW,'demo-app').ok,false);
});
