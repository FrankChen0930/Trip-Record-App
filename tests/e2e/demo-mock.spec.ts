import { test, expect } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
test('demo launcher: simulation, guards, accounts, fixtures and window cleanup', async () => {
  test.setTimeout(210_000);
  const env: NodeJS.ProcessEnv = { NODE_ENV: 'test', ...Object.fromEntries(['PATH','HOME','USER','TMPDIR','LANG','LD_LIBRARY_PATH'].filter(key=>process.env[key]).map(key=>[key,process.env[key]!])) };
  const result = await promisify(execFile)(process.execPath,['--experimental-strip-types','scripts/demo/smoke.ts'],{env,encoding:'utf8',timeout:200_000,maxBuffer:128*1024});
  expect(result.stdout).toContain('SIMULATION');
  expect(result.stdout + result.stderr).not.toMatch(/hydrat/i);
});
