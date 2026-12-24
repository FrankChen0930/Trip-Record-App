import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { isolatedEnv, runIsolated } from './with-isolated-env.mjs';
import { isWorkspace, workspaceDirectory, removeIdleWorkspace } from './isolated-workspace.mjs';
test('flag-off and flag-on E2E servers have separate guarded workspaces and explicit flags', async () => {
  const root = mkdtempSync(join(tmpdir(), 'trip-currency-isolation-'));
  mkdirSync(join(root, 'node_modules'));
  try {
    assert.notEqual(workspaceDirectory(root, 'e2e'), workspaceDirectory(root, 'e2e-currency'));
    assert.equal(isWorkspace(workspaceDirectory(root, 'e2e-currency')), true);
    const results = await Promise.all([false, true].map(multiCurrency => runIsolated([
      process.execPath, '-e', `if(process.env.NEXT_PUBLIC_FEATURE_MULTI_CURRENCY!==${JSON.stringify(multiCurrency ? '1' : '0')}) process.exit(1);`,
    ], { root, appEnv: 'test', purpose: multiCurrency ? 'e2e-currency' : 'e2e', multiCurrency })));
    assert.deepEqual(results, [0, 0]);
    assert.throws(() => workspaceDirectory(root, '../../unrelated'), /Invalid isolation purpose/);
  } finally {
    for (const purpose of ['e2e', 'e2e-currency']) removeIdleWorkspace(root, purpose);
    rmSync(root, { recursive: true, force: true });
  }
});

test('Playwright worker config reevaluation preserves both server ports', () => {
  const configUrl = new URL('../../playwright.config.ts', import.meta.url).href;
  const script = `
    const first = (await import(${JSON.stringify(configUrl)} + '?parent')).default;
    const second = (await import(${JSON.stringify(configUrl)} + '?worker')).default;
    const currency = c => c.projects.find(p => p.name === 'currency-mobile').use.baseURL;
    if (currency(first) !== currency(second) || first.use.baseURL !== second.use.baseURL) process.exit(1);
    if (currency(first) === first.use.baseURL) process.exit(2);
  `;
  const result = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], { env: isolatedEnv({}, 'test'), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});
