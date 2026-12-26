import { defineConfig, devices } from '@playwright/test';

// Keep this CJS-loaded Playwright config independent of import.meta-based ESM
// CLI modules. The local test package itself is ESM.
const url = new URL(process.env.LOCAL_APP_URL ?? '');
if (!['http:','https:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.username||url.password||url.search||url.hash||url.pathname !== '/' || !['b','c'].includes(process.env.LOCAL_LAYER ?? '')) throw new Error('LOCAL_BROWSER_CONFIGURATION');
const suite = process.env.LOCAL_SUITE ?? (process.env.LOCAL_LAYER === 'b' ? 'rc8' : 'korea');
if (!['ai-candidates','rc8','korea','persistence','import','tour','acceptance','features','feature-c08','feature-b06','feature-b07','feature-b12','feature-b11','feature-a09','feature-c01'].includes(suite) || (suite === 'rc8') !== (process.env.LOCAL_LAYER === 'b')) throw new Error('LOCAL_BROWSER_SUITE_LAYER');
export default defineConfig({
  testDir: './tests/local', testMatch: `${suite}.spec.ts`, fullyParallel: false,
  workers: 1, retries: 0, timeout: 120_000, expect: { timeout: 15_000 },
  outputDir: 'test-results/local', reporter: [['list']],
  use: { ...devices['Desktop Chrome'], baseURL: url.origin, timezoneId: 'Asia/Seoul',
    actionTimeout: 10_000, navigationTimeout: 45_000, serviceWorkers: 'block', reducedMotion: 'reduce', trace: 'off', screenshot: 'only-on-failure' },
  // Intentionally no webServer: the coordinator owns the already running app.
});
