import { defineConfig, devices } from '@playwright/test';
import { execFileSync } from 'node:child_process';

const port = Number(process.env.TRIP_E2E_PORT ?? execFileSync(process.execPath, ['-e', "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})"], { encoding: 'utf8' }).trim());
if (!Number.isInteger(port) || port < 1) throw new Error('Invalid isolated test port');
process.env.TRIP_E2E_PORT = String(port);
process.env.LD_LIBRARY_PATH = '/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu';
const local = process.env.E2E_LAYER === 'local';
const travelPort = Number(process.env.TRIP_TRAVEL_E2E_PORT ?? execFileSync(process.execPath, ['-e', "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})"], { encoding: 'utf8' }).trim());
if (!Number.isInteger(travelPort) || travelPort < 1 || travelPort > 65535 || travelPort === port) throw new Error('Invalid isolated travel test port');
process.env.TRIP_TRAVEL_E2E_PORT = String(travelPort);
export default defineConfig({
  testDir: local ? './tests/e2e-local' : './tests/e2e',
  fullyParallel: false, workers: 1, retries: 0, timeout: 45_000,
  expect: { timeout: 10_000 },
  outputDir: local ? 'test-results/local' : 'test-results/mock',
  reporter: [['list'], ['json', { outputFile: local ? 'test-results/local-results.json' : 'test-results/mock-results.json' }]],
  use: { baseURL: `http://127.0.0.1:${port}`, serviceWorkers: 'block', trace: 'retain-on-failure', screenshot: 'only-on-failure', reducedMotion: 'reduce' },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-pixel', use: { ...devices['Pixel 7'], defaultBrowserType: 'chromium' } },
    { name: 'mobile-iphone', use: { ...devices['iPhone 14'], defaultBrowserType: 'chromium' } },
  ],
  webServer: local ? undefined : [{
    command: `node scripts/dev/start-e2e-server.mjs ${port}`, url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false, timeout: 180_000,
  }, {
    command: `node scripts/dev/start-e2e-server.mjs ${travelPort} --travel`, url: `http://127.0.0.1:${travelPort}`,
    reuseExistingServer: false, timeout: 180_000,
  }],
});
