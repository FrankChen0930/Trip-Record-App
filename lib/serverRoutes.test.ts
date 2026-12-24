import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { requireMember, authErrorResponse, AccessError } from './serverAuth.ts';
import { checkOrigin } from './apiGuard.ts';
import { photoUrlsResponse } from './photoUrls.ts';

// Execute the actual route source with real guards and a synthetic Auth/DB client.
// Only module loading is adapted for Next's aliases; upstream services must never run.
for (const path of ['photos/urls', 'photos/presign', 'photos/object', 'places/search', 'places/nearby', 'places/details', 'places/hours', 'places/import-list']) {
  test(`${path}: anonymous 401 and verified Google but unbound 403 before service/body access`, async () => {
    let verified = 0, membership = 0;
    const authorize = (req: Request) => requireMember(req, () => ({
      auth: { getUser: async () => { verified++; return { data: { user: { id: 'synthetic-google-unbound' } }, error: null }; } },
      from: (table: string) => {
        assert.equal(table, 'trip_members');
        const query = { select: () => query, eq: () => query, limit: async () => { membership++; return { data: [], error: null }; } };
        return query;
      },
    }) as never);
    const exports: Record<string, (req: Request) => Promise<Response>> = {};
    const code = ts.transpileModule(readFileSync(`app/api/${path}/route.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    runInNewContext(code, { exports, require: (name: string) => {
      if (name === '@/lib/serverAuth') return { requireMember: authorize, authErrorResponse, AccessError };
      if (name === '@/lib/apiGuard') return { checkOrigin };
      if (name === '@/lib/photoUrls') return { photoUrlsResponse: (req: Request, deps: { sign: (key: string, ttl: number) => Promise<string> }) => photoUrlsResponse(req, { ...deps, authorize }) };
      if (name === 'next/server') return { NextResponse: Response };
      return new Proxy({}, { get: () => () => { throw new Error(`Unexpected service access: ${name}`); } });
    } });
    for (const signedIn of [false, true]) {
      const req = new Request(`https://app.test/api/${path}`, { method: path === 'photos/object' ? 'DELETE' : 'POST', headers: { host: 'app.test', origin: 'https://app.test', ...(signedIn ? { authorization: 'Bearer synthetic-google' } : {}) }, body: 'invalid JSON must not be parsed' });
      const response = await (exports.POST ?? exports.DELETE)(req);
      assert.equal(response.status, signedIn ? 403 : 401);
      assert.deepEqual(await response.json(), { error: signedIn ? 'MEMBER_REQUIRED' : 'AUTH_REQUIRED' });
    }
    assert.equal(verified, 1);
    assert.equal(membership, 1);
  });
}
