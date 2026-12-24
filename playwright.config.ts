import { defineConfig, devices } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { e2ePorts } from './scripts/dev/e2e-ports.mjs';

const { port, phase1Port } = e2ePorts(process.env, () => execFileSync(process.execPath, ['-e', "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})"], { encoding: 'utf8' }).trim());
process.env.LD_LIBRARY_PATH = '/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu';
const local = process.env.E2E_LAYER === 'local';
export default defineConfig({
  testDir: local ? './tests/e2e-local' : './tests/e2e',
  fullyParallel: false, workers: 1, retries: 0, timeout: 45_000,
  expect: { timeout: 10_000 },
  outputDir: local ? 'test-results/local' : 'test-results/mock',
  reporter: [['list'], ['json', { outputFile: local ? 'test-results/local-results.json' : 'test-results/mock-results.json' }]],
  use: { baseURL: `http://127.0.0.1:${port}`, serviceWorkers: 'block', trace: 'retain-on-failure', screenshot: 'only-on-failure', reducedMotion: 'reduce' },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /phase1-management/ },
    { name: 'mobile-pixel', use: { ...devices['Pixel 7'], defaultBrowserType: 'chromium' }, testIgnore: /phase1-management/ },
    { name: 'mobile-iphone', use: { ...devices['iPhone 14'], defaultBrowserType: 'chromium' }, testIgnore: /phase1-management/ },
    ...(!local ? [{ name: 'phase1-management', testMatch: /phase1-management/, use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, baseURL: `http://127.0.0.1:${phase1Port}` } }] : []),
  ],
  webServer: local ? undefined : [{
    command: `node scripts/dev/start-e2e-server.mjs ${port}`, url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false, timeout: 180_000,
  }, { command: `node scripts/dev/start-e2e-server.mjs ${phase1Port} --phase1`, url: `http://127.0.0.1:${phase1Port}`, reuseExistingServer: false, timeout: 180_000 }],
});
