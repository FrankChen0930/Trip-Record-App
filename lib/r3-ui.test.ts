import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
test('R3-7 normal trip creation and editing use authorized group defaults', async () => {
  const { tripGroupSelection } = await import('../features/home/tripGroupSelection.ts');
  assert.equal(tripGroupSelection(false, ['group-a'], null), 'group-a');
  assert.equal(tripGroupSelection(false, ['group-a'], 'other'), 'group-a');
  assert.equal(tripGroupSelection(false, [], null), null);
  assert.equal(tripGroupSelection(true, ['group-a'], null), null);
  const page = source('app/page.tsx');
  assert.match(page, /disabled=\{!canCreateTrip\}/);
  assert.match(page, /isAdmin && <button\s+type="button"\s+onClick=\{\(\) => setSelectedGroupId\(null\)\}/);
});
test('R3-8 zero-row trip mutation rejects permission loss and roster errors propagate', async () => {
  const { requireMutationRows } = await import('./mutationResult.ts');
  assert.throws(() => requireMutationRows({ data: [], error: null }), /權限/);
  assert.throws(() => requireMutationRows({ data: [{}], error: null }), /權限/);
  assert.throws(() => requireMutationRows({ data: [{ id: 'trip-a' }], error: { message: 'denied' } }), /denied/);
  assert.doesNotThrow(() => requireMutationRows({ data: [{ id: 'trip-a' }], error: null }));
  const { rosterState } = await import('../features/members/rosterState.ts');
  const error = new Error('synthetic roster failure');
  assert.deepEqual(rosterState([{ isLoading: false, error: null }, { isLoading: false, error }]), { isLoading: false, error, isError: true });
  assert.match(source('features/trips/hooks/useTripMutations.ts'), /requireMutationRows/);
  assert.match(source('features/members/hooks/useTripMembers.ts'), /rosterState/);
  assert.match(source('app/trip/[id]/expense/page.tsx'), /rosterError/);
});
test('R3-9 unavailable Data API is maintenance, distinct from unauthorized', async () => {
  const { authorizationFailure } = await import('../features/auth/authorizationFailure.ts');
  for (const error of [{ status: 404 }, { status: 503 }, { message: 'TypeError: Failed to fetch' }, new TypeError('fetch failed')])
    assert.equal(authorizationFailure(error), 'maintenance');
  assert.equal(authorizationFailure({ code: '42501', message: 'permission denied' }), 'failed');
  assert.equal(authorizationFailure({ code: 'PGRST202', status: 404 }), 'failed');
  assert.match(source('features/auth/AuthBridge.tsx'), /服務維護中，請稍後再試/);
  const { queryError } = await import('./queryError.ts');
  assert.equal(authorizationFailure(queryError({ message: 'unavailable' }, 503)), 'maintenance');
  assert.match(source('app/page.tsx'), /<QueryError error=\{tripsError/);
});
test('R3-10 login explains preassigned email without PIN claims', () => {
  const login = source('features/auth/components/LoginScreen.tsx');
  assert.doesNotMatch(login, /四位|四碼|PIN/);
  assert.match(login, /預先指定/);
});
