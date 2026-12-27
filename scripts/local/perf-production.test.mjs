import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { productionDirectory, productionEnv, assertProductionEnv, assertBundleText, verifyBundle } from './perf-production.mjs';
import { localAuthEnabled } from '../../lib/env/local.mjs';
import { diskCounters, diskDelta, samplerCommand, boundedWriter } from './perf-sampler.mjs';
import { withPerfLock } from './perf-lock.mjs';

test('production environment is p only; local login stays disabled; inherited secrets are discarded', () => {
 const s = { API_URL: 'http://127.0.0.1:55621', DB_URL: 'postgresql://postgres:synthetic@127.0.0.1:55622/postgres', ANON_KEY: 'synthetic-anon' };
 const env = productionEnv(s, { PATH: process.env.PATH, SUPABASE_SERVICE_ROLE_KEY: 'must-discard', NODE_OPTIONS: 'must-discard', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:55521' });
 assert.equal(env.NODE_ENV, 'production'); assert.equal(env.SUPABASE_SERVICE_ROLE_KEY, ''); assert.equal(env.NODE_OPTIONS, undefined);
 assert.equal(localAuthEnabled(env), false); assert.equal(env.NEXT_PUBLIC_LOCAL_AUTH, '');
 for (const [key, value] of [['NODE_ENV', 'development'], ['NEXT_PUBLIC_LOCAL_AUTH', '1'], ['R2_ENDPOINT_OVERRIDE', s.API_URL + '/storage/v1/s3'],
  ['NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:55521'], ['SUPABASE_DB_URL', 'postgresql://postgres:x@127.0.0.1:55422/postgres'], ['ALLOWED_ORIGINS', 'http://127.0.0.1:3000']]) assert.throws(() => assertProductionEnv({ ...env, [key]: value }));
 assert.notEqual(productionDirectory('/tmp/a'), productionDirectory('/tmp/b')); assert.match(productionDirectory('/tmp/a'), /trip-record-p-prod-[a-f0-9]{16}$/);
});
test('bundle checks URL ports without rejecting arbitrary minified numbers; require p in client and server', () => {
 assert.equal(assertBundleText('const a=3000; const b=55521; "http://127.0.0.1:55621"'), true);
 for (const host of ['127.0.0.1', 'localhost', '[::1]']) for (const port of [3000, 55420, 55421, 55422, 55429, 55520, 55521, 55522, 55529, 54321]) assert.throws(() => assertBundleText(`"http://${host}:${port}/rest/v1"`));
 assert.throws(() => assertBundleText('"http:\\/\\/127.0.0.1:55521"'));
 assert.throws(() => assertBundleText('"https://synthetic.supabase.co"'));
 const directory = mkdtempSync(join(tmpdir(), 'p-prod-test-'));
 try {
  for (const section of ['static', 'server']) { mkdirSync(join(directory, '.next', section), { recursive: true }); writeFileSync(join(directory, '.next', section, 'app.js'), '"http://127.0.0.1:55621"'); }
  writeFileSync(join(directory, '.next', 'BUILD_ID'), 'synthetic-build');
  const verified = verifyBundle(directory); assert.equal(verified.build_id, 'synthetic-build');
  writeFileSync(join(directory, '.next', 'server', 'app.js'), '"http://127.0.0.1:55521"'); assert.throws(() => verifyBundle(directory));
  writeFileSync(join(directory, '.next', 'server', 'app.js'), 'no configuration'); assert.throws(() => verifyBundle(directory), /P_URL_MISSING/);
 } finally { rmSync(directory, { recursive: true }); }
});
test('sampler accepts only p containers; disk deltas and capped evidence have deterministic semantics', () => {
 assert.deepEqual(samplerCommand(['supabase_db_trip-record-local-p']).slice(-1), ['supabase_db_trip-record-local-p']);
 for (const names of [[], ['supabase_db_trip-record-local-c'], ['supabase_db_trip-record-local-b'], ['--all']]) assert.throws(() => samplerCommand(names));
 const before = diskCounters('8 0 sda 1 2 3 4 5 6 7 8 9 10 11');
 const after = diskCounters('8 0 sda 1 2 4 4 5 6 9 8 9 12 11');
 assert.deepEqual(diskDelta(before, after).sda, { read_bytes: 512, write_bytes: 1024, io_ms: 2 });
 const directory = mkdtempSync(join(tmpdir(), 'p-sampler-test-'));
 try {
  const file = join(directory, 'sample.jsonl'), write = boundedWriter(file, 300);
  assert.equal(write({ synthetic: true }), true); assert.equal(write({ payload: 'a'.repeat(300) }), false);
  assert.equal(write({ ignored: true }), false); assert.ok(readFileSync(file).length <= 300);
  assert.deepEqual(readFileSync(file, 'utf8').trim().split('\n').map(s => JSON.parse(s)).at(-1), { sampling: 'capped' });
  assert.throws(() => boundedWriter(file));
 } finally { rmSync(directory, { recursive: true }); }
});
test('heavy jobs share a nonblocking lock and release it even on failure', async () => {
 await withPerfLock(async () => {
  await assert.rejects(withPerfLock(() => assert.fail('must not enter')), /HEAVY_JOB_LOCKED/);
 });
 await assert.rejects(withPerfLock(async () => { throw new Error('synthetic'); }), /synthetic/);
 await withPerfLock(async () => {});
});
