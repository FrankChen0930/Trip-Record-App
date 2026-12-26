import { defineConfig, devices } from '@playwright/test';
import { execFileSync } from 'node:child_process';

// One all-feature synthetic snapshot, one project per invocation, no local DB.
const port = process.env.TRIP_HOME_PORT ?? execFileSync(process.execPath, ['-e', "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})"], { encoding: 'utf8' }).trim();
process.env.TRIP_HOME_PORT = port;
const mode = process.env.TRIP_HOME_MODE ?? 'dev';
export default defineConfig({
  testDir: './tests/e2e', testMatch: /home-finish\.spec\.ts/, workers: 1, retries: 0, timeout: 60_000,
  expect: { timeout: 10_000 }, outputDir: 'test-results/home-finish',
  reporter: [['list'], ['json', { outputFile: 'test-results/finish/results.json' }]],
  use: { baseURL: `http://127.0.0.1:${port}`, reducedMotion: 'reduce', trace: 'retain-on-failure', screenshot: 'only-on-failure', serviceWorkers: 'block' },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-pixel', use: { ...devices['Pixel 7'], defaultBrowserType: 'chromium' } },
    { name: 'mobile-iphone', use: { ...devices['iPhone 14'], defaultBrowserType: 'chromium' } },
  ],
  webServer: { command: `node scripts/dev/start-home-e2e-server.mjs ${port} ${mode}`, url: `http://127.0.0.1:${port}`, reuseExistingServer: false, timeout: 240_000 },
});
