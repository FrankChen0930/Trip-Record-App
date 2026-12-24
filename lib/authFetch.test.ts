import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as boundary from '../features/auth/sessionBoundary.ts';

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
const identity = boundary.createIdentityBoundary(() => boundary.resetSessionState());
function load(auth: unknown, fetcher: typeof fetch) {
  const exports: { authFetch?: (url: string, init?: RequestInit) => Promise<Response> } = {};
  const source = ts.transpileModule(readFileSync('lib/authFetch.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  runInNewContext(source, { exports, Headers, Error, AbortSignal, require: (name: string) => name.includes('sessionBoundary') ? boundary : { supabase: { auth } }, fetch: fetcher });
  return exports.authFetch!;
}
const session = (token: string, user = 'demo-a') => ({ data: { session: { access_token: token, user: { id: user } } }, error: null });

test('API token lookup crossing account switch/sign-out never sends the old token; same-user refresh uses fresh token', async () => {
  let complete!: (value: unknown) => void;
  const sent: string[] = [];
  const authFetch = load({ getSession: () => new Promise(resolve => { complete = resolve; }) }, async (_url, init) => { sent.push(new Headers(init?.headers).get('Authorization')!); return new Response(); });
  for (const transition of ['switch', 'sign-out']) {
    identity('SIGNED_IN', 'demo-a');
    const pending = authFetch('/api/photos/urls');
    identity(transition === 'switch' ? 'SIGNED_IN' : 'SIGNED_OUT', transition === 'switch' ? 'demo-b' : null);
    complete(session(`old-a-${transition}`));
    await assert.rejects(pending, boundary.SessionChangedError);
  }
  assert.deepEqual(sent, []);
  identity('SIGNED_IN', 'demo-b');
  const pending = authFetch('/api/photos/urls');
  identity('TOKEN_REFRESHED', 'demo-b');
  complete(session('fresh-b', 'demo-b'));
  await pending;
  assert.deepEqual(sent, ['Bearer fresh-b']);
});

test('concurrent 401s share one refresh and each retry once with the newer same-user token', async () => {
  identity('SIGNED_IN', 'demo-a');
  let token = 'old', refreshes = 0, unauthorized = 0;
  const release = deferred(), both = deferred();
  const sent: string[] = [];
  const authFetch = load({
    getSession: async () => session(token),
    refreshSession: async () => { refreshes++; await release.promise; token = 'new'; identity('TOKEN_REFRESHED', 'demo-a'); return session(token); },
  }, async (_url, init) => {
    const bearer = new Headers(init?.headers).get('Authorization')!;
    sent.push(bearer);
    if (bearer === 'Bearer old') { if (++unauthorized === 2) both.resolve(); return new Response(null, { status: 401 }); }
    return new Response(null, { status: 200 });
  });
  const pending = Promise.all([authFetch('/api/photos/presign'), authFetch('/api/photos/urls')]);
  await both.promise;
  // Drain token lookups while the shared refresh remains pending.
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(refreshes, 1);
  release.resolve();
  assert.deepEqual((await pending).map(response => response.status), [200, 200]);
  assert.equal(refreshes, 1);
  assert.deepEqual(sent, ['Bearer old', 'Bearer old', 'Bearer new', 'Bearer new']);
});

for (const variant of ['unchanged', 'refresh-error', 'retry-401'] as const) {
  test(`terminal 401 (${variant}) has at most one refresh and one retry`, async () => {
    identity('SIGNED_IN', 'demo-a');
    let token = 'old', refreshes = 0, requests = 0;
    const authFetch = load({ getSession: async () => session(token), refreshSession: async () => {
      refreshes++;
      if (variant === 'retry-401') token = 'new';
      return { ...session(token), error: variant === 'refresh-error' ? new Error('synthetic refresh failed') : null };
    } }, async () => { requests++; return new Response(null, { status: 401 }); });
    assert.equal((await authFetch('/api/photos/urls')).status, 401);
    assert.equal(refreshes, 1);
    assert.equal(requests, variant === 'retry-401' ? 2 : 1);
  });
}

for (const status of [403, 400, 500]) {
  test(`${status} never refreshes or retries`, async () => {
    identity('SIGNED_IN', 'demo-a');
    let requests = 0;
    const authFetch = load({ getSession: async () => session('old'), refreshSession: () => assert.fail('must not refresh') }, async () => { requests++; return new Response(null, { status }); });
    assert.equal((await authFetch('/api/photos/urls')).status, status);
    assert.equal(requests, 1);
  });
}

test('identity change during refresh aborts without sending B token or retrying A', async () => {
  identity('SIGNED_IN', 'demo-a');
  const started = deferred(), release = deferred();
  let user = 'demo-a';
  const sent: string[] = [];
  const authFetch = load({ getSession: async () => session(user, user), refreshSession: async () => {
    started.resolve(); await release.promise; return session(user, user);
  } }, async (_url, init) => { sent.push(new Headers(init?.headers).get('Authorization')!); return new Response(null, { status: 401 }); });
  const pending = authFetch('/api/photos/urls');
  await started.promise;
  identity('SIGNED_IN', 'demo-b'); user = 'demo-b'; release.resolve();
  await assert.rejects(pending, boundary.SessionChangedError);
  assert.deepEqual(sent, ['Bearer demo-a']);
});

test('already newer same-user token retries without another refresh; changed identity from SDK fails closed', async () => {
  identity('SIGNED_IN', 'demo-a');
  let lookups = 0, requests = 0;
  const authFetch = load({ getSession: async () => session(++lookups === 1 ? 'old' : 'new'), refreshSession: () => assert.fail('new token already exists') }, async () => new Response(null, { status: ++requests === 1 ? 401 : 200 }));
  assert.equal((await authFetch('/api/photos/urls')).status, 200);
  assert.equal(requests, 2);
  const mismatched = load({ getSession: async () => session('b', 'demo-b') }, async () => assert.fail('must not send'));
  await assert.rejects(mismatched('/api/photos/urls'), boundary.SessionChangedError);
});

test('a concurrent stale token lookup arriving after refresh settles reuses that refresh result', async () => {
  identity('SIGNED_IN', 'demo-a');
  let lookups = 0, refreshes = 0, token = 'old';
  const stalled = deferred<ReturnType<typeof session>>(), lookupStarted = deferred();
  const sent: string[] = [];
  const authFetch = load({
    getSession: async () => {
      if (++lookups === 4) { lookupStarted.resolve(); return stalled.promise; }
      return session(token);
    },
    refreshSession: async () => { refreshes++; token = 'new'; return session(token); },
  }, async (_url, init) => {
    const bearer = new Headers(init?.headers).get('Authorization')!; sent.push(bearer);
    return new Response(null, { status: bearer === 'Bearer old' ? 401 : 200 });
  });
  const first = authFetch('/api/photos/urls');
  const second = authFetch('/api/photos/presign');
  await lookupStarted.promise;
  assert.equal((await first).status, 200);
  stalled.resolve(session('old'));
  assert.equal((await second).status, 200);
  assert.equal(refreshes, 1);
  assert.deepEqual(sent, ['Bearer old', 'Bearer old', 'Bearer new', 'Bearer new']);
});
