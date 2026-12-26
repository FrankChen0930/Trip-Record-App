import { test } from 'node:test';
import assert from 'node:assert/strict';
import { e2ePorts } from './e2e-ports.mjs';
test('workers reuse all controller ports instead of allocating unreachable endpoints', () => {
  const controller: Record<string, string> = {};
  let port = 32100;
  const expected = e2ePorts(controller, () => ++port);
  assert.deepEqual(expected, { port: 32101, phase1Port: 32102, currencyPort: 32103, travelPort: 32104, importPort: 32105, phase4Port: 32106, homePort: 32107 });
  for (let worker = 0; worker < 3; worker++) {
    assert.deepEqual(e2ePorts({ ...controller }, () => { throw new Error('worker must not allocate'); }), expected);
  }
});
test('explicit valid ports are preserved and invalid or shared ports are rejected', () => {
  assert.deepEqual(e2ePorts({ TRIP_E2E_PORT: '32100', TRIP_E2E_PHASE1_PORT: '32101', TRIP_E2E_TRAVEL_PORT: '32102', TRIP_E2E_IMPORT_PORT: '32103', TRIP_E2E_PHASE4_PORT: '32104', TRIP_E2E_HOME_PORT: '32105' }, () => 1), { port: 32100, phase1Port: 32101, currencyPort: 1, travelPort: 32102, importPort: 32103, phase4Port: 32104, homePort: 32105 });
  for (const invalid of ['', '0', '-1', '65536', 'NaN', '1.5']) {
    assert.throws(() => e2ePorts({ TRIP_E2E_PORT: invalid, TRIP_E2E_PHASE1_PORT: '32101' }, () => 1), /Invalid isolated test port/);
    assert.throws(() => e2ePorts({ TRIP_E2E_PORT: '32101', TRIP_E2E_PHASE1_PORT: invalid }, () => 1), /Invalid isolated test port/);
  }
  assert.throws(() => e2ePorts({ TRIP_E2E_PORT: '32101', TRIP_E2E_PHASE1_PORT: '32101' }, () => 1), /distinct ports/);
  for (const invalid of ['', '0', '-1', '65536', 'NaN', '1.5']) {
    assert.throws(() => e2ePorts({ TRIP_E2E_PORT: '32100', TRIP_E2E_PHASE1_PORT: '32101', TRIP_E2E_CURRENCY_PORT: invalid }, () => 1), /Invalid isolated test port/);
  }
  for (const duplicate of ['32100', '32101']) {
    assert.throws(() => e2ePorts({ TRIP_E2E_PORT: '32100', TRIP_E2E_PHASE1_PORT: '32101', TRIP_E2E_CURRENCY_PORT: duplicate }, () => 1), /distinct ports/);
  }
});

test('actual Playwright config keeps worker project URL equal to controller server URL', async () => {
  const { spawnSync } = await import('node:child_process');
  const { resolve } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const configUrl = pathToFileURL(resolve('playwright.config.ts')).href;
  const script = `import config from ${JSON.stringify(configUrl)}; process.stdout.write(JSON.stringify({project:config.projects.find(p=>p.name==='phase1-management').use.baseURL,server:config.webServer[1].url,port:process.env.TRIP_E2E_PHASE1_PORT}));`;
  for (let worker = 0; worker < 2; worker++) {
    const result = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], {
      env: { TRIP_E2E_PORT: '32100', TRIP_E2E_PHASE1_PORT: '32101' }, encoding: 'utf8', timeout: 10000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { project: 'http://127.0.0.1:32101', server: 'http://127.0.0.1:32101', port: '32101' });
  }
});

test('travel port rejects invalid and duplicate allocations', () => {
  for (const travel of ['', '0', '-1', '65536', 'NaN', '1.5', '32100', '32101', '32102']) {
    assert.throws(() => e2ePorts({ TRIP_E2E_PORT: '32100', TRIP_E2E_PHASE1_PORT: '32101', TRIP_E2E_CURRENCY_PORT: '32102', TRIP_E2E_TRAVEL_PORT: travel }, () => 1));
  }
});

test('import port rejects invalid and duplicate allocations', () => {
  for (const value of ['', '0', '-1', '65536', 'NaN', '1.5', '32100', '32101', '32102', '32103']) {
    assert.throws(() => e2ePorts({ TRIP_E2E_PORT: '32100', TRIP_E2E_PHASE1_PORT: '32101', TRIP_E2E_CURRENCY_PORT: '32102', TRIP_E2E_TRAVEL_PORT: '32103', TRIP_E2E_IMPORT_PORT: value }, () => 1));
  }
});
