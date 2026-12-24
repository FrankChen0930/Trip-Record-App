import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { assertNoEnvFiles, prepareWorkspace, removeIdleWorkspace, workspaceDirectory } from './isolated-workspace.mjs';
import { isolatedEnv } from './with-isolated-env.mjs';

const envFiles = ['.env', '.env.local', '.env.development', '.env.development.local', '.env.production', '.env.production.local', '.env.test', '.env.test.local'];
const canary = 'CANARY_UNLISTED_SECRET=fake-canary-123\nNEXT_PUBLIC_SUPABASE_URL=https://fake-prod.supabase.co\nR2_SECRET_ACCESS_KEY=fake\n';
const nextEnv = resolve('node_modules/@next/env');
const wrapper = resolve('scripts/dev/with-isolated-env.mjs');
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'trip-isolation-fixture-'));
  writeFileSync(join(root, 'package.json'), '{"name":"fixture","private":true}');
  mkdirSync(join(root, 'app'));
  writeFileSync(join(root, 'app/page.tsx'), 'export default function Page() { return null; }');
  for (const name of envFiles) writeFileSync(join(root, name), canary);
  // Nested env files and unrelated paths must also be omitted without being read.
  writeFileSync(join(root, 'app/.env.unknown'), canary);
  mkdirSync(join(root, '.next'));
  writeFileSync(join(root, '.next/do-not-copy'), 'cache');
  return root;
}

test('snapshot excludes every env file and Next loads none in development/production/test', () => {
  const root = fixture();
  let workspace;
  try {
    workspace = prepareWorkspace(root);
    assertNoEnvFiles(workspace.directory);
    assert.ok(!readdirSync(workspace.directory).includes('.next'));
    for (const mode of ['development', 'production', 'test']) {
      const result = spawnSync(process.execPath, ['-e', `const {loadEnvConfig}=require(${JSON.stringify(nextEnv)}); const r=loadEnvConfig(process.cwd(), ${mode === 'development'}); console.log(JSON.stringify({env:process.env,files:r.loadedEnvFiles}));`], {
        cwd: workspace.directory, env: { ...isolatedEnv({}, 'test'), NODE_ENV: mode }, encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
      const output = JSON.parse(result.stdout);
      assert.deepEqual(output.files, []);
      assert.ok(!result.stdout.includes('fake-canary'));
      assert.ok(!result.stdout.includes('fake-prod'));
      assert.equal(output.env.CANARY_UNLISTED_SECRET, undefined);
      assert.equal(output.env.R2_SECRET_ACCESS_KEY, '');
    }
    writeFileSync(join(workspace.directory, '.env.injected'), canary);
    assert.throws(() => assertNoEnvFiles(workspace.directory), /forbidden env/);
    workspace.release();
    assert.throws(() => prepareWorkspace(root), /forbidden env/);
    rmSync(join(workspace.directory, '.env.injected'));
  } finally {
    workspace?.release();
    if (workspace) rmSync(workspace.directory, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});

test('wrapper child has only allowlisted parent values and synthetic loopback settings', () => {
  const root = fixture();
  let directory;
  try {
    const result = spawnSync(process.execPath, [wrapper, '--', process.execPath, '-e', 'console.log(JSON.stringify(process.env))'], {
      cwd: root,
      env: { ...process.env, CANARY_PARENT_SECRET: 'parent-canary-456', NEXT_PUBLIC_SUPABASE_URL: 'https://fake-prod.supabase.co', NODE_OPTIONS: '', AWS_SECRET_ACCESS_KEY: 'parent-canary-456' },
      encoding: 'utf8',
    });
    directory = result.stdout.split('\n')[0].split('workspace: ')[1];
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout.trim().split('\n').at(-1)!);
    assert.equal(output.NEXT_PUBLIC_SUPABASE_URL, 'http://127.0.0.1:54321');
    for (const name of ['CANARY_PARENT_SECRET', 'CANARY_UNLISTED_SECRET', 'AWS_SECRET_ACCESS_KEY']) assert.equal(output[name], undefined);
    for (const value of ['fake-canary-123', 'parent-canary-456', 'fake-prod.supabase.co']) assert.ok(!result.stdout.includes(value));
    assertNoEnvFiles(directory);
  } finally {
    if (directory) rmSync(directory, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});

test('snapshots mirror edits/deletions, refuse source symlinks, and reject concurrent use', () => {
  const root = fixture();
  let workspace;
  try {
    workspace = prepareWorkspace(root);
    assert.throws(() => prepareWorkspace(root), /already in use/);
    writeFileSync(join(root, 'app/new.ts'), 'updated');
    workspace.sync();
    assert.ok(readdirSync(join(workspace.directory, 'app')).includes('new.ts'));
    rmSync(join(root, 'app/new.ts'));
    workspace.sync();
    assert.ok(!readdirSync(join(workspace.directory, 'app')).includes('new.ts'));
    symlinkSync(join(root, '.env.local'), join(root, 'app/secret.ts'));
    assert.throws(() => workspace.sync(), /symlinks/);
  } finally {
    workspace?.release();
    if (workspace) rmSync(workspace.directory, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});

test('dead locks are reclaimed but surviving children prevent cleanup', () => {
  const root = fixture();
  let workspace;
  try {
    workspace = prepareWorkspace(root);
    assert.throws(() => removeIdleWorkspace(root, 'command'), /already in use/);
    workspace.release();
    const lock = `${workspace.directory}.lock`;
    mkdirSync(lock);
    writeFileSync(join(lock, 'pid'), '2147483647');
    writeFileSync(join(lock, 'child'), String(process.pid));
    assert.throws(() => removeIdleWorkspace(root, 'command'), /still running/);
    writeFileSync(join(lock, 'child'), '2147483647');
    removeIdleWorkspace(root, 'command');
    assert.ok(!existsSync(workspace.directory));
    assert.ok(!existsSync(lock));
  } finally {
    workspace?.release();
    if (workspace) rmSync(workspace.directory, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});

test('phase1 e2e snapshot has its own bounded namespace and lock', () => {
  const root = fixture();
  let off, on;
  try {
    off = prepareWorkspace(root, { purpose: 'e2e' });
    on = prepareWorkspace(root, { purpose: 'e2e-phase1' });
    assert.notEqual(off.directory, on.directory);
    assertNoEnvFiles(on.directory);
    assert.throws(() => prepareWorkspace(root, { purpose: 'e2e-phase1' }), /already in use/);
    assert.throws(() => prepareWorkspace(root, { purpose: '../arbitrary' }), /Invalid isolation purpose/);
  } finally {
    off?.release(); on?.release();
    removeIdleWorkspace(root, 'e2e'); removeIdleWorkspace(root, 'e2e-phase1');
    rmSync(root, { recursive: true, force: true });
  }
});

test('travel E2E snapshot has an independent lock and cleanup cannot remove the flag-off snapshot', () => {
  const root = fixture();
  let legacy;
  let travel;
  try {
    legacy = prepareWorkspace(root, { purpose: 'e2e' });
    travel = prepareWorkspace(root, { purpose: 'e2e-travel' });
    assert.notEqual(legacy.directory, travel.directory);
    assertNoEnvFiles(legacy.directory);
    assertNoEnvFiles(travel.directory);
    assert.throws(() => prepareWorkspace(root, { purpose: 'e2e-travel' }), /already in use/);
    assert.throws(() => workspaceDirectory(root, 'e2e-arbitrary'), /Invalid isolation purpose/);
    travel.release();
    removeIdleWorkspace(root, 'e2e-travel');
    assert.ok(!existsSync(travel.directory));
    assert.ok(existsSync(legacy.directory));
    assert.throws(() => removeIdleWorkspace(root, 'e2e'), /already in use/);
  } finally {
    travel?.release();
    legacy?.release();
    if (travel) rmSync(travel.directory, { recursive: true, force: true });
    if (legacy) rmSync(legacy.directory, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});
