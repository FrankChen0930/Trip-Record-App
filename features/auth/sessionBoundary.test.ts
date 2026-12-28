import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resetSessionState, sessionGeneration, assertSessionGeneration, sessionSignal, createIdentityBoundary, captureSessionOperation, SessionChangedError } from './sessionBoundary.ts';

test('consent captured before the bridge first identity reset fails with SESSION_CHANGED (original bug)', async () => {
  const event = createIdentityBoundary(() => resetSessionState());
  const operation = captureSessionOperation();
  event('INITIAL_SESSION', 'consent-user');
  assert.equal(operation.signal.aborted, true);
  assert.throws(() => operation.assert(), { name: 'SessionChangedError', code: 'SESSION_CHANGED' });
  await assert.rejects(operation.run(() => 'consent'), SessionChangedError);
});

test('consent captured after the bridge initial reset for the same user passes assert and run', async () => {
  const event = createIdentityBoundary(() => resetSessionState());
  event('INITIAL_SESSION', 'consent-user');
  const operation = captureSessionOperation();
  assert.equal(operation.userId, 'consent-user');
  assert.equal(operation.signal.aborted, false);
  assert.doesNotThrow(() => operation.assert());
  assert.equal(await operation.run(() => Promise.resolve('consent')), 'consent');
});

test('an account switch still aborts and invalidates a captured consent operation', async () => {
  const event = createIdentityBoundary(() => resetSessionState());
  event('INITIAL_SESSION', 'consent-user');
  const operation = captureSessionOperation();
  event('SIGNED_IN', 'different-user');
  assert.equal(operation.signal.aborted, true);
  assert.throws(() => operation.assert(), { name: 'SessionChangedError', code: 'SESSION_CHANGED' });
  await assert.rejects(operation.run(() => 'consent'), SessionChangedError);
});

test('same-user TOKEN_REFRESHED preserves a captured consent operation', async () => {
  const event = createIdentityBoundary(() => resetSessionState());
  event('INITIAL_SESSION', 'consent-user');
  const operation = captureSessionOperation();
  event('TOKEN_REFRESHED', 'consent-user');
  assert.equal(operation.signal.aborted, false);
  assert.doesNotThrow(() => operation.assert());
  assert.equal(await operation.run(() => Promise.resolve('consent')), 'consent');
});

test('reset drops all user preferences, keeps Auth storage and theme, and invalidates pending work', () => {
  const values = new Map(['my_member_id', 'plan-panel-sizes:v1', 'trip_a_dayZero', 'trip_b_photoDay', 'app-theme', 'sb-127-auth-token'].map(key => [key, 'synthetic']));
  const storage = { get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null, removeItem: (key: string) => { values.delete(key); } };
  const before = sessionGeneration();
  const signal = sessionSignal();
  assertSessionGeneration(before);
  resetSessionState(storage);
  assert.equal(signal.aborted, true);
  assert.equal(sessionSignal().aborted, false);
  assert.throws(() => assertSessionGeneration(before), /SESSION_CHANGED/);
  assert.deepEqual([...values.keys()], ['app-theme', 'sb-127-auth-token']);
});

test('identity events clear A data/media on sign-out and switch, while same-user token refresh retains caches', async () => {
  const { createIdentityBoundary } = await import('./sessionBoundary.ts');
  const { MediaCache } = await import('../photos/lib/mediaCache.ts');
  const data = new Map<string, string>();
  let resets = 0;
  const event = createIdentityBoundary(() => { resets++; data.clear(); resetSessionState(); });
  event('INITIAL_SESSION', 'a');
  data.set('trip', 'a-private-trip');
  const a = new MediaCache(async () => ({ photo: { url: 'signed-a', expiresAt: 900000 } }), () => 0);
  await a.load(['photo']);
  const generation = sessionGeneration();
  event('TOKEN_REFRESHED', 'a');
  event('SIGNED_IN', 'a');
  assert.equal(resets, 1);
  assert.equal(sessionGeneration(), generation);
  assert.equal(data.get('trip'), 'a-private-trip');
  assert.equal((await a.load(['photo'])).photo.url, 'signed-a');
  event('SIGNED_IN', 'b');
  assert.equal(data.size, 0);
  assert.deepEqual(await a.load(['photo']), {});
  const b = new MediaCache(async () => ({ photo: { url: 'signed-b', expiresAt: 900000 } }), () => 0);
  data.set('trip', 'b-private-trip');
  assert.equal((await b.load(['photo'])).photo.url, 'signed-b');
  event('SIGNED_OUT', null);
  assert.equal(resets, 3);
  assert.equal(data.size, 0);
  assert.deepEqual(await b.load(['photo']), {});
});

test('delayed autosave cancels on A to B to A; same-user refresh remains valid; disposal cancels', async () => {
  const { createIdentityBoundary, scheduleSessionTask } = await import('./sessionBoundary.ts');
  const event = createIdentityBoundary(() => resetSessionState());
  const writes: string[] = [];
  event('SIGNED_IN', 'demo-a');
  scheduleSessionTask(() => writes.push('stale-a'), 10);
  event('SIGNED_IN', 'demo-b'); event('SIGNED_IN', 'demo-a');
  scheduleSessionTask(() => writes.push('current-a'), 10);
  event('TOKEN_REFRESHED', 'demo-a');
  const dispose = scheduleSessionTask(() => writes.push('unmounted'), 10); dispose();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.deepEqual(writes, ['current-a']);
});
