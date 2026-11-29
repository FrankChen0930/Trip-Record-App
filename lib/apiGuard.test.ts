import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedOrigin, checkOrigin } from './apiGuard.ts';
const req = (headers: Record<string, string>) => new Request('https://app.test/api', { headers: { host: 'app.test', ...headers } });
test('允許同 host、Referer 後備及明列來源', () => {
  assert.ok(isAllowedOrigin(req({ origin: 'https://app.test' }), '', false));
  assert.ok(isAllowedOrigin(req({ referer: 'https://app.test/places?a=b' }), '', false));
  assert.ok(isAllowedOrigin(req({ origin: 'https://other.test:3000' }), ' https://other.test:3000, https://third.test ', false));
});
test('拒絕缺少來源、惡意來源與偽造後綴；Origin 優先', () => {
  for (const headers of [{}, { origin: 'null' }, { origin: 'https://app.test.evil' }, { origin: 'https://evil.test', referer: 'https://app.test' }]) {
    assert.equal(isAllowedOrigin(req(headers), '', false), false);
  }
  assert.equal(checkOrigin(req({ origin: 'null' }))?.status, 403);
});
test('localhost 例外僅限開發環境且不接受相似網域', () => {
  assert.ok(isAllowedOrigin(req({ origin: 'http://localhost:3000' }), '', true));
  assert.equal(isAllowedOrigin(req({ origin: 'http://localhost:3000' }), '', false), false);
  assert.equal(isAllowedOrigin(req({ origin: 'http://localhost.evil:3000' }), '', true), false);
});
