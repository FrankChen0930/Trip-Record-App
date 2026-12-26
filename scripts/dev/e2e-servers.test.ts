import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { e2eServers, defaultFeatureFlags } from './e2e-servers.mjs';
import { isWorkspace, workspaceDirectory, removeIdleWorkspace } from './isolated-workspace.mjs';
import { isolatedEnv, runIsolated } from './with-isolated-env.mjs';

test('every registered server gets a distinct guarded snapshot and only its own flags', async () => {
  const root = mkdtempSync(join(tmpdir(), 'trip-servers-isolation-'));
  mkdirSync(join(root, 'node_modules'));
  try {
    const directories = e2eServers.map(server => workspaceDirectory(root, server.purpose));
    assert.equal(new Set(directories).size, e2eServers.length);
    for (const directory of directories) assert.equal(isWorkspace(directory), true);
    assert.equal(isWorkspace(join(tmpdir(), 'trip-record-isolated-0123456789abcdef-e2e-unknown')), false);
    assert.equal(isWorkspace(join(root, 'trip-record-isolated-0123456789abcdef-e2e')), false);
    for (const server of e2eServers) {
      const expected = { ...defaultFeatureFlags, ...server.flags };
      const code = await runIsolated([process.execPath, '-e', `const expected = ${JSON.stringify(expected)};
        for (const [flag, value] of Object.entries(expected)) if (process.env[flag] !== value) process.exit(1);
        if (!process.env.NODE_OPTIONS.includes('network.cjs')) process.exit(2);
        if (!process.env.NEXT_FONT_GOOGLE_MOCKED_RESPONSES) process.exit(3);
      `], { root, appEnv: 'test', purpose: server.purpose });
      assert.equal(code, 0, server.name);
    }
    await assert.rejects(runIsolated([process.execPath, '-e', 'process.exit(0)'], { root, purpose: 'e2e-unknown' }), /Invalid isolation purpose/);
  } finally {
    for (const { purpose } of e2eServers) removeIdleWorkspace(root, purpose);
    rmSync(root, { recursive: true, force: true });
  }
});

test('controller and reloaded worker configs preserve every project/server URL and test boundary', () => {
  const configUrl = new URL('../../playwright.config.ts', import.meta.url).href;
  const script = `
    const configs = [
      (await import(${JSON.stringify(configUrl)} + '?controller')).default,
      (await import(${JSON.stringify(configUrl)} + '?worker')).default,
    ];
    const cases = [['phase1-management', 'phase1-management.spec.ts'], ['currency-mobile', 'multi-currency.spec.ts'], ['travel-mobile', 'travel.spec.ts'], ['travel-desktop', 'travel.spec.ts'], ['ai-import-mobile', 'ai-import.spec.ts'], ['ai-import-mobile', 'ai-candidates.spec.ts'], ['phase4-features', 'feature-b06.spec.ts']];
    for (const config of configs) {
      if (config.projects.length !== 11 || config.webServer.length !== 7) process.exit(1);
      const demo = config.projects.find(p => p.name === 'demo-smoke');
      if (!demo.testMatch.test('demo-mock.spec.ts')) process.exit(7);
      for (const base of config.projects.slice(0, 3)) {
        if (!base.testIgnore.some(pattern => pattern.test('demo-mock.spec.ts'))) process.exit(8);
      }
      for (const [name, file] of cases) {
        const project = config.projects.find(p => p.name === name);
        if (!project.testMatch.test(file)) process.exit(2);
        if (!config.webServer.some(server => server.url === project.use.baseURL)) process.exit(3);
        for (const base of config.projects.slice(0, 3)) {
          if (!base.testIgnore.some(pattern => pattern.test(file))) process.exit(4);
        }
      }
      if (new Set(config.webServer.map(server => server.url)).size !== 7) process.exit(5);
    }
    if (JSON.stringify(configs[0].webServer) !== JSON.stringify(configs[1].webServer)) process.exit(6);
  `;
  const result = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], { env: isolatedEnv({}, 'test'), encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
});

test('bounded import plus desktop run starts exactly the default, membership, travel and import servers', () => {
  const configUrl = new URL('../../playwright.config.ts', import.meta.url).href;
  const script = `const c=(await import(${JSON.stringify(configUrl)})).default; if(c.webServer.length!==4 || !c.webServer[0].command.endsWith(' e2e') || !c.webServer[1].command.endsWith('e2e-phase1') || !c.webServer[2].command.endsWith('e2e-travel') || !c.webServer[3].command.endsWith('e2e-import')) process.exit(1);`;
  const result=spawnSync(process.execPath,['--experimental-strip-types','--input-type=module','-e',script],{env:{...isolatedEnv({},'test'),TRIP_E2E_PROJECTS:'desktop-chromium,ai-import-mobile'},encoding:'utf8',timeout:10000});
  assert.equal(result.status,0,result.stderr);
});

for (const project of ['desktop-chromium', 'mobile-pixel', 'mobile-iphone']) {
  test(`bounded ${project} starts the servers used by every base-suite spec`, () => {
    const configUrl = new URL('../../playwright.config.ts', import.meta.url).href;
    const script = `const c=(await import(${JSON.stringify(configUrl)})).default;
      const purposes=c.webServer.map(s=>s.command.split(' ').at(-1));
      if(JSON.stringify(purposes)!==JSON.stringify(['e2e','e2e-phase1','e2e-travel'])) process.exit(1);`;
    const result = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], {
      env: { ...isolatedEnv({}, 'test'), TRIP_E2E_PROJECTS: project }, encoding: 'utf8', timeout: 10000,
    });
    assert.equal(result.status, 0, result.stderr);
  });
}
