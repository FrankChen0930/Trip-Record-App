import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main, requiredNames, parseAssignments, checkValues } from './staging-env-check.mjs';

const cli = fileURLToPath(new URL('./staging-env-check.mjs', import.meta.url));
const fixture = () => ({
  ...Object.fromEntries(requiredNames.map(name => [name, `synthetic-${name.toLowerCase()}`])),
  APP_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'https://demo-staging.supabase.co',
});
const run = values => checkValues(values, ['demo-production']);
const failed = checks => checks.filter(check => !check.ok).map(check => check.name);
const jwt = role => `demo.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.demo`;

test('complete synthetic staging input passes; every required blank/missing name fails', () => {
  assert.deepEqual(failed(run(fixture())), []);
  for (const name of requiredNames) {
    for (const empty of ['', '   ', undefined]) {
      assert.ok(failed(run({ ...fixture(), [name]: empty })).includes(name), name);
    }
  }
});

test('production host is refused case-insensitively; a distinct staging ref passes', () => {
  assert.ok(failed(run({ ...fixture(), NEXT_PUBLIC_SUPABASE_URL: 'https://DEMO-PRODUCTION.supabase.co/' })).includes('NEXT_PUBLIC_SUPABASE_URL'));
  assert.ok(failed(checkValues(fixture(), ['demo-production', 'DEMO-STAGING'])).includes('NEXT_PUBLIC_SUPABASE_URL'));
});

test('reject ambiguous URLs, local URLs and credentials instead of allowing host lookalikes', () => {
  for (const url of ['garbage', 'http://demo-staging.supabase.co', 'https://demo-production.supabase.co.example.test',
    'https://demo-production.supabase.co.', 'https://demo-staging.supabase.co:8443',
    'https://demo:demo@demo-staging.supabase.co', 'https://demo-staging.supabase.co/rest/v1',
    'https://demo-staging.supabase.co/?demo=1', 'https://demo-staging.supabase.co/#demo', 'http://127.0.0.1:54321']) {
    assert.ok(failed(run({ ...fixture(), NEXT_PUBLIC_SUPABASE_URL: url })).includes('NEXT_PUBLIC_SUPABASE_URL'), url);
  }
});

test('only Next production build mode is accepted for hosted staging', () => {
  for (const APP_ENV of ['test', 'development', 'staging']) assert.ok(failed(run({ ...fixture(), APP_ENV })).includes('APP_ENV'));
});

test('public variables refuse legacy service-role JWTs, new secret keys and aliases', () => {
  for (const value of [jwt('service_role'), 'sb_secret_synthetic-only', 'service_role', '  sb_secret_synthetic-only  ']) {
    for (const name of ['NEXT_PUBLIC_SUPABASE_ANON_KEY', 'NEXT_PUBLIC_EXTRA']) {
      assert.ok(failed(run({ ...fixture(), [name]: value })).includes(name));
    }
  }
  assert.ok(failed(run({ ...fixture(), SUPABASE_SERVICE_ROLE_KEY: 'synthetic-private', NEXT_PUBLIC_ALIAS: 'synthetic-private' })).includes('NEXT_PUBLIC_ALIAS'));
  assert.ok(failed(run({ ...fixture(), R2_SECRET_ACCESS_KEY: 'synthetic-private', NEXT_PUBLIC_ALIAS: 'synthetic-private' })).includes('NEXT_PUBLIC_ALIAS'));
  for (const key of [jwt('anon'), 'sb_publishable_synthetic', 'synthetic.not-json.demo']) {
    assert.deepEqual(failed(run({ ...fixture(), NEXT_PUBLIC_SUPABASE_ANON_KEY: key })), []);
  }
});

test('parser supports comments, export, BOM, CRLF, quoted hashes and equals without evaluation', () => {
  const values = parseAssignments('\uFEFF# fixture\r\nexport DEMO="a#b=c" # note\r\nOTHER=plain # note\r\nSINGLE=\'demo\'\r\nEMPTY=\r\n');
  assert.deepEqual({ ...values }, { DEMO: 'a#b=c', OTHER: 'plain', SINGLE: 'demo', EMPTY: '' });
  assert.equal(Object.getPrototypeOf(values), null);
});

test('parser fails closed for duplicates, malformed lines, multiline and interpolation', () => {
  for (const text of ['BAD-NAME=demo', 'DEMO=x\nDEMO=y', 'DEMO="unterminated', 'DEMO="multi\nline"',
    'DEMO=$(echo demo)', 'DEMO=${OTHER}', 'DEMO=`demo`', 'DEMO="a"extra', 'DEMO=a\\nb']) {
    assert.throws(() => parseAssignments(text), /^Error: ENV_FILE$/);
  }
});

async function temporary(fn) {
  const directory = await mkdtemp(join(tmpdir(), 'trip-staging-check-'));
  try { await fn(directory); } finally { await rm(directory, { recursive: true, force: true }); }
}
const contents = values => Object.entries(values).map(([name, value]) => `${name}=${value}`).join('\n');

test('CLI uses only the supplied file, prints only names/status, and ignores inherited credentials', async () => {
  await temporary(async directory => {
    const file = join(directory, 'synthetic-input.txt');
    await writeFile(file, contents(fixture()));
    const result = spawnSync(process.execPath, [cli, file, '--forbid-ref', 'demo-production'], {
      cwd: directory, encoding: 'utf8', env: { NEXT_PUBLIC_SUPABASE_URL: 'https://demo-production.supabase.co' },
    });
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    assert.ok(result.stdout.trim().split('\n').every(line => /^[A-Za-z_][A-Za-z0-9_]* PASS$/.test(line)));
    for (const value of Object.values(fixture())) assert.ok(!result.stdout.includes(value));
  });
});

test('CLI failure never prints secrets, raw malformed text, paths or upstream errors', async () => {
  await temporary(async directory => {
    const file = join(directory, 'synthetic-input.txt');
    for (const text of [contents({ ...fixture(), NEXT_PUBLIC_EXTRA: jwt('service_role') }), 'sensitive-synthetic-invalid-line']) {
      await writeFile(file, text);
      const lines = [];
      assert.equal(await main([file, '--forbid-ref', 'demo-production'], line => lines.push(line)), 1);
      assert.ok(lines.every(line => /^[A-Za-z_][A-Za-z0-9_]* (PASS|FAIL)$/.test(line)));
      assert.ok(!lines.join('\n').includes(directory));
      assert.ok(!lines.join('\n').includes('sensitive-synthetic-invalid-line'));
      assert.ok(!lines.join('\n').includes(jwt('service_role')));
    }
  });
});

test('missing/invalid arguments refuse to load ambient env files or default paths', async () => {
  for (const args of [[], ['missing'], ['missing', '--forbid-ref'], ['missing', '--forbid-ref', 'https://demo.example.test'],
    ['--env-file', '--forbid-ref', 'demo'], ['missing', '--unknown', 'demo'], ['missing', '--forbid-ref', 'demo', 'extra']]) {
    const lines = [];
    assert.equal(await main(args, line => lines.push(line)), 1);
    assert.deepEqual(lines, ['CLI_ARGUMENTS FAIL']);
  }
});

test('missing files, directories, symlinks and oversized files have redacted diagnostics', async () => {
  await temporary(async directory => {
    const target = join(directory, 'synthetic-large.txt');
    await writeFile(target, 'x'.repeat(128 * 1024 + 1));
    const link = join(directory, 'synthetic-link');
    await symlink(target, link);
    for (const file of [join(directory, 'missing'), directory, target, link]) {
      const lines = [];
      assert.equal(await main([file, '--forbid-ref', 'demo-production'], line => lines.push(line)), 1);
      assert.deepEqual(lines, ['ENV_FILE FAIL']);
    }
  });
});

test('import has no CLI or environment loading side effects', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToImport())})`], {
    encoding: 'utf8', env: {},
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
});
function pathToImport() { return new URL('./staging-env-check.mjs', import.meta.url).href; }

test('legacy file helper also rejects production bucket/environment and checks explicit deployment inputs', () => {
  assert.ok(failed(run({ ...fixture(), R2_BUCKET: 'trip-photos' })).includes('R2_BUCKET'));
  assert.ok(failed(run({ ...fixture(), VERCEL_ENV: 'production' })).includes('VERCEL_ENV'));
  assert.ok(failed(run({ ...fixture(), VERCEL_ENV: 'preview', TRIP_RECORD_EXPECTED_ENV: 'staging' })).includes('TRIP_RECORD_ALLOWED_SUPABASE_REFS'));
});
