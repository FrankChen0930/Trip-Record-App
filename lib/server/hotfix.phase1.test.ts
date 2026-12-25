import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorizeHotfixTrip } from './hotfix.ts';
import { SupabaseRepository } from './repository.ts';
import { lifecycleAllows } from '../authz/lifecycle.ts';
test('Phase 1 media/trip qualification allows organizer and all participant kinds; no admin bypass', async () => {
  for (const role of ['organizer', 'participant', 'spectator', 'none', null]) {
    const auth = { memberId: 'demo-member', admin: true, client: { rpc: async (name: string, args: unknown) => {
      assert.equal(name, 'app_trip_role'); assert.deepEqual(args, { p_trip: 'demo-trip' });
      return { data: role, error: null };
    }, from: () => { throw new Error('legacy query must not run'); } } as never };
    if (role === 'organizer' || role === 'participant') await authorizeHotfixTrip(auth, 'demo-trip', true);
    else await assert.rejects(authorizeHotfixTrip(auth, 'demo-trip', true), { code: 'TRIP_FORBIDDEN' });
  }
  await assert.rejects(authorizeHotfixTrip({ memberId: 'demo-member', admin: true, client: { rpc: async () => ({ error: {} }) } as never }, 'demo-trip', true), { code: 'AUTHORIZATION_UNAVAILABLE' });
});
test('repository reads persistent lifecycle and version; unknown state remains locked', async () => {
  for (const lifecycle of ['planning', 'ongoing', 'completed', 'archived', 'invalid', undefined]) {
    const repo = new SupabaseRepository({ rpc: async () => ({ error: null, data: {
      id: 'demo-trip', groupId: 'demo-group', organizerMemberId: 'demo-member', visibility: 'private', participants: [], lifecycle, version: 7,
    } }) } as never);
    const facts = await repo.trip({ member: { id: 'demo-member' } } as never, 'demo-trip');
    assert.ok(facts);
    assert.equal(facts.trip.version, 7);
    assert.equal(lifecycleAllows(facts.trip, '2027-01-16T00:00:00Z', 'edit_expenses'), ['planning', 'ongoing'].includes(lifecycle!));
  }
});

test('repository resolves expense ownership from created_by and keeps unknown historical authors closed', async () => {
  for (const created_by of ['demo-author', null]) {
    const row = { id: 'demo-expense', trip_id: 'demo-trip', created_by };
    const query = { select: (columns: string) => { assert.equal(columns, 'id,trip_id,created_by'); return query; },
      eq: (column: string, value: string) => { assert.equal(column, 'id'); assert.equal(value, row.id); return query; },
      maybeSingle: async () => ({ data: row, error: null }) };
    const repo = new SupabaseRepository({ from: (table: string) => { assert.equal(table, 'trip_expenses'); return query; } } as never);
    const result = await repo.resource({} as never, 'expense', row.id);
    assert.deepEqual(result, created_by ? { id: row.id, tripId: row.trip_id, kind: 'expense', ownerMemberId: created_by } : null);
  }
});
