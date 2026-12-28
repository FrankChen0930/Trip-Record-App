import { test } from 'node:test';
import assert from 'node:assert/strict';
import { context, NOW, privateTrip } from '../authz/fixtures.ts';
import { authorizeTripAction } from './authorization.ts';
import { createRequestContext, type RequestContext } from './context.ts';
import { MemoryRepository, SupabaseRepository } from './repository.ts';
import { ServerDataError, dataErrorResponse, uuid, reason } from './errors.ts';
const tripId = '00000000-0000-4000-8000-000000000200';
function setup(name = '乙', visibility: 'private' | 'group_shared' = 'group_shared') {
  const c = context(name);
  const repository = new MemoryRepository([{ account: c.account!, member: c.member!, memberships: c.memberships }], [{ trip: { ...c.trip, id: tripId, visibility }, participants: c.participants.map(p => ({ ...p, tripId: p.tripId === c.trip.id ? tripId : p.tripId })) }]);
  const ctx: RequestContext = { userId: c.account!.id, memberId: c.member!.id, repository, channel: 'human', now: () => NOW };
  return { ctx, repository };
}
test('server authorization: organizer/member/admin/Owner, one-off and cross-group decisions', async () => {
  for (const name of ['甲', '乙', '丁', '己']) await authorizeTripAction(setup(name).ctx, tripId, 'edit_itinerary');
  for (const name of ['乙', '丁', '己', 'Admin']) await assert.rejects(authorizeTripAction(setup(name).ctx, tripId, 'manage_participants'), { status: 403 });
  await authorizeTripAction(setup('甲').ctx, tripId, 'manage_participants');
  for (const name of ['Owner', '戊', 'Admin']) await assert.rejects(authorizeTripAction(setup(name, 'private').ctx, tripId, 'read_summary'), { status: 404 });
});
test('server authorization: removed/pending/unbound/suspended identities fail closed, current facts reloaded', async () => {
  const { ctx, repository } = setup();
  await authorizeTripAction(ctx, tripId, 'edit_places');
  repository.trips[0].participants = [];
  await assert.rejects(authorizeTripAction(ctx, tripId, 'edit_places'), { status: 403 });
  repository.actors[0].memberships = [];
  await assert.rejects(authorizeTripAction(ctx, tripId, 'read_summary'), { status: 404 });
  for (const status of ['unbound', 'suspended', 'archived'] as const) {
    repository.actors[0].member.status = status;
    await assert.rejects(authorizeTripAction(ctx, tripId, 'read_summary'), { status: 403 });
  }
  repository.actors = [];
  await assert.rejects(authorizeTripAction(ctx, tripId, 'read_summary'), { status: 403 });
});
test('server authorization: missing/private/cross-trip IDs have identical response; unknown fields and actions denied', async () => {
  const { ctx } = setup('戊', 'private');
  const responses = [];
  for (const id of [tripId, '00000000-0000-4000-8000-000000000999']) {
    try { await authorizeTripAction(ctx, id, 'read_summary'); } catch (e) { const r = dataErrorResponse(e); responses.push([r.status, await r.json()]); }
  }
  assert.deepEqual(responses[0], responses[1]);
  for (const action of ['read_field', 'unknown'] as const) await assert.rejects(authorizeTripAction(setup().ctx, tripId, action as never), { status: 403 });
  await assert.rejects(authorizeTripAction(setup().ctx, tripId, 'read_private_doc', { resourceId: '00000000-0000-4000-8000-000000000901' }), { status: 404 });
});
test('server context uses verified serverAuth actor; request roles cannot become identity', async () => {
  const { ctx, repository } = setup();
  const req = new Request('http://app.example.test', { headers: { authorization: 'Bearer synthetic' } });
  const result = await createRequestContext(req, { repository, authenticate: async () => ({ memberId: ctx.memberId, userId: ctx.userId, admin: false, client: {} as never }), now: ctx.now });
  await authorizeTripAction(result, tripId, 'read_summary');
  await assert.rejects(createRequestContext(req, { authenticate: async () => ({ memberId: 'untrusted', admin: true, client: {} as never }) }), { status: 401 });
});
test('server maintenance: exact target, mandatory audit, max duration and MCP isolation', async () => {
  const { ctx, repository } = setup('Owner', 'private');
  repository.trips[0].trip = { ...privateTrip, id: tripId };
  const maintenance = { id: 'demo-maintenance', ownerAccountId: ctx.userId, reason: '合成核對', target: { type: 'trip' as const, id: tripId }, scope: ['read_summary' as const], readOnly: true, writeGrants: [], createdAt: NOW, reauthenticatedAt: NOW, expiresAt: '2027-01-10T12:15:00Z' };
  await assert.rejects(authorizeTripAction({ ...ctx, maintenance }, tripId, 'read_summary'), { message: 'AUDIT_REQUIRED' });
  let audits = 0;
  await authorizeTripAction({ ...ctx, maintenance, audit: async () => { audits++; } }, tripId, 'read_summary');
  assert.equal(audits, 1);
  await assert.rejects(authorizeTripAction({ ...ctx, maintenance, channel: 'mcp' }, tripId, 'read_summary'), { status: 403 });
  await assert.rejects(authorizeTripAction({ ...ctx, maintenance: { ...maintenance, expiresAt: '2027-01-10T13:00:00Z' } }, tripId, 'read_summary'), { status: 404 });
});
test('repository errors redacted, invalid inputs fail before repository access', async () => {
  const { ctx } = setup();
  await assert.rejects(authorizeTripAction(ctx, 'invalid', 'read_summary'), { status: 400 });
  assert.throws(() => uuid(null)); assert.throws(() => reason(' ')); assert.equal(reason(' 合成 '), '合成');
  const response = dataErrorResponse(new Error('private-provider-detail'));
  assert.equal(response.status, 500); assert.deepEqual(await response.json(), { error: 'REQUEST_FAILED' });
  const repo = new SupabaseRepository({ rpc: async () => ({ data: null, error: { message: 'internal' } }) } as never);
  await assert.rejects(repo.actor('demo-account', 'demo-member'), new ServerDataError('AUTHORIZATION_UNAVAILABLE', 503));
});

test('resource ownership is loaded by port; foreign trip resources and forged request ownership fail closed', async () => {
  const { ctx, repository } = setup();
  const resourceId = '00000000-0000-4000-8000-000000000901';
  repository.resources = [{ id: resourceId, tripId: 'foreign-trip', kind: 'photo', ownerMemberId: ctx.memberId }];
  await assert.rejects(authorizeTripAction(ctx, tripId, 'remove_photo', { resourceId }), { status: 404 });
  repository.resources[0].tripId = tripId;
  await authorizeTripAction(ctx, tripId, 'remove_photo', { resourceId });
  repository.resources[0].ownerMemberId = 'another-member';
  await assert.rejects(authorizeTripAction(ctx, tripId, 'remove_photo', { resourceId }), { status: 403 });
  await assert.rejects(authorizeTripAction({ ...ctx, channel: 'mcp' }, tripId, 'read_summary'), { message: 'MCP_GRANT_REQUIRED' });
});
test('Supabase port resolves current actor and spectator facts through limited caller-scoped RPCs', async () => {
  const calls: unknown[] = [];
  const memberId = 'demo-member';
  const repo = new SupabaseRepository({ rpc: async (name: string, args: unknown) => {
    calls.push([name, args]);
    return { error: null, data: name === 'app_current_membership' ? { id: memberId, nickname: '合成成員', status: 'active', platformRole: 'member', groups: [{ groupId: 'demo-group', role: 'member' }] } : { id: tripId, groupId: 'demo-group', visibility: 'limited', organizerMemberId: null, participants: [{ memberId: 'other', tripId, kind: 'one_off' }] } };
  } } as never);
  const actor = await repo.actor('demo-account', memberId);
  assert.ok(actor);
  const facts = await repo.trip(actor, tripId);
  assert.equal(facts?.trip.visibility, 'limited'); assert.deepEqual(facts?.participants, []);
  assert.equal(facts?.trip.lifecycle, 'archived'); assert.equal(await repo.resource(actor, 'photo', tripId), null);
  const ctx: RequestContext = { userId: 'demo-account', memberId, repository: repo, now: () => NOW, channel: 'human' };
  await authorizeTripAction(ctx, tripId, 'read_summary');
  await assert.rejects(authorizeTripAction(ctx, tripId, 'read_field', { field: 'album' }), { status: 403 });
  assert.ok(calls.some(c => JSON.stringify(c) === JSON.stringify(['app_trip_authorization_facts', { p_trip: tripId }])));
});
test('request context normalizes authentication errors and input helpers reject malformed JSON/numbers', async () => {
  const { AccessError } = await import('../serverAuth.ts');
  const { jsonObject, boundedInteger } = await import('./errors.ts');
  for (const [code, status] of [['AUTH_REQUIRED', 401], ['MEMBER_REQUIRED', 403], ['AUTHORIZATION_UNAVAILABLE', 503]] as const) {
    try { await createRequestContext(new Request('http://app.example.test'), { authenticate: async () => { throw new AccessError(code, status); } }); assert.fail('must reject'); }
    catch (error) { const response = dataErrorResponse(error); assert.equal(response.status, status); assert.deepEqual(await response.json(), { error: code }); }
  }
  for (const body of ['null', '[]', 'invalid']) await assert.rejects(jsonObject(new Request('http://app.example.test', { method: 'POST', body })), { status: 400 });
  assert.deepEqual(await jsonObject(new Request('http://app.example.test', { method: 'POST', body: '{"demo":true}' })), { demo: true });
  for (const value of [NaN, Infinity, '1', 1.5, 101]) assert.throws(() => boundedInteger(value, 0, 100));
  assert.equal(boundedInteger(100, 0, 100), 100);
});
test('Supabase repository carries only caller legacy compatibility; revocation removes editing immediately', async () => {
  let eligible = true;
  const memberId='demo-member';
  const repo = new SupabaseRepository({ rpc: async (name: string) => ({ error: null, data: name === 'app_current_membership'
    ? { id:memberId,nickname:'合成成員',status:'active',platformRole:'member',groups:[{groupId:'demo-group',role:'member'}] }
    : { id:tripId,groupId:'demo-group',visibility:'group_shared',organizerMemberId:null,participants:[],lifecycle:'planning',
      legacyGroupEdit:eligible,legacySnapshotMemberIds:eligible ? [memberId,'foreign-member'] : [] } }) } as never);
  const ctx: RequestContext={ userId:'demo-account',memberId,repository:repo,now:()=>NOW,channel:'human' };
  const allowed=await authorizeTripAction(ctx,tripId,'edit_itinerary');
  assert.deepEqual(allowed.trip.legacySnapshotMemberIds,[memberId]);
  await assert.rejects(authorizeTripAction(ctx,tripId,'manage_participants'),{status:403});
  eligible=false;
  await assert.rejects(authorizeTripAction(ctx,tripId,'edit_itinerary'),{status:403});
});
