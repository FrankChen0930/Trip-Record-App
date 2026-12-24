import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInvitationsApi } from './api.ts';
import { createMembershipsApi } from '../memberships/api.ts';
import { MembershipApiError, RPC_MESSAGES, membershipErrorCode, membershipErrorMessage, type MembershipRpcClient } from './errors.ts';

test('all symbolic RPC failures map to Traditional Chinese; unknown details are never exposed', () => {
  for (const [code, message] of Object.entries(RPC_MESSAGES)) {
    assert.equal(membershipErrorCode({ message: code }), code);
    assert.equal(membershipErrorMessage({ message: code }), message);
    assert.match(message, /[\u4e00-\u9fff]/);
  }
  assert.equal(membershipErrorCode({ code: '42501' }), 'INVITE_FORBIDDEN');
  assert.equal(membershipErrorCode({ code: '22P02' }), 'INVALID_INPUT');
  assert.equal(membershipErrorCode({ message: 'constructor' }), 'REQUEST_FAILED');
  assert.equal(membershipErrorMessage({ message: 'private-person@example.test token=synthetic' }), RPC_MESSAGES.REQUEST_FAILED);
});
test('typed API forwards RPC names, safe defaults, explicit accept, and per-item batch failures', async () => {
  const calls: { name: string; args?: Record<string, unknown> }[] = [];
  const client: MembershipRpcClient = { async rpc(name, args) { calls.push({ name, args }); return { data: name === 'app_batch_approve_applications' ? [{ id: 'demo-a', ok: false, error: 'INVITE_FULL' }] : null, error: null }; } };
  const api = createInvitationsApi(client);
  await api.create({ target: { type: 'group', groupId: 'demo-group' } });
  assert.equal(calls[0].name, 'app_create_invitation');
  assert.equal(calls[0].args?.p_mode, 'review');
  assert.equal(calls[0].args?.p_max_uses, null);
  assert.equal(calls[0].args?.p_confirm_privileged_binding, false);
  await api.preview('synthetic-token');
  assert.ok(!calls.some(c => c.name === 'app_accept_invitation'));
  await api.accept('synthetic-token');
  assert.equal(calls[2].args?.p_token, 'synthetic-token');
  assert.deepEqual(await api.batchApprove(['demo-a']), [{ id: 'demo-a', ok: false, error: 'INVITE_FULL' }]);
  await createMembershipsApi(client).setGroupAdmin('demo-group', 'demo-member', true);
  assert.deepEqual(calls.at(-1), { name: 'app_set_group_admin', args: { p_group: 'demo-group', p_member: 'demo-member', p_admin: true } });
  await api.create({ target: { type: 'group', groupId: 'demo-group' }, mode: 'email_bound', bindingMemberId: 'demo-member', confirmPrivilegedBinding: true });
  assert.equal(calls.at(-1)?.args?.p_confirm_privileged_binding, true);
});
test('RPC failure throws a safe typed error with no raw database payload', async () => {
  const client: MembershipRpcClient = { async rpc() { return { data: null, error: { code: 'P0001', message: 'INVITE_FULL' } }; } };
  await assert.rejects(createInvitationsApi(client).accept('synthetic'), e => e instanceof MembershipApiError && e.code === 'INVITE_FULL' && e.message === RPC_MESSAGES.INVITE_FULL);
});
