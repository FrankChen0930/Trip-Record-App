import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as boundary from '../features/auth/sessionBoundary.ts';

test('API token lookup crossing account switch/sign-out never sends the old token; same-user refresh uses fresh token', async () => {
  let complete!: (value: unknown) => void;
  const sent: string[] = [];
  const exports: { authFetch?: (url: string) => Promise<unknown> } = {};
  const source = ts.transpileModule(readFileSync('lib/authFetch.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  runInNewContext(source, { exports, Headers, Error, AbortSignal, require: (name: string) => name.includes('sessionBoundary') ? boundary : {
    supabase: { auth: { getSession: () => new Promise(resolve => { complete = resolve; }) } },
  }, fetch: async (_url: string, init: RequestInit) => { sent.push(new Headers(init.headers).get('Authorization')!); return new Response(); } });
  for (const transition of ['switch', 'sign-out']) {
    const pending = exports.authFetch!('/api/photos/urls');
    boundary.resetSessionState();
    complete({ data: { session: { access_token: `old-a-${transition}` } } });
    await assert.rejects(pending, /SESSION_CHANGED/);
  }
  assert.deepEqual(sent, []);
  const pending = exports.authFetch!('/api/photos/urls');
  complete({ data: { session: { access_token: 'fresh-b' } } });
  await pending;
  assert.deepEqual(sent, ['Bearer fresh-b']);
});
