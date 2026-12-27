import { assertRoundTarget } from './scripts/import/p4a2-plan.mjs';
import { defineConfig, devices } from '@playwright/test';
assertRoundTarget(process.env);
if (!process.env.PERF_OUTPUT) throw new Error('LOCAL_PERF_OUTPUT');
const device = process.env.LOCAL_PERF_DEVICE;
if (device !== 'desktop-chromium' && device !== 'mobile-pixel') throw new Error('LOCAL_PERF_DEVICE');
export default defineConfig({
 testDir: './tests/local', testMatch: 'p-perf.spec.ts', fullyParallel: false, workers: 1, retries: 0,
 timeout: 720_000, expect: { timeout: 15_000 }, reporter: [['list']], outputDir: `${process.env.PERF_OUTPUT}/playwright-${device}`,
 use: { ...devices[device === 'mobile-pixel' ? 'Pixel 7' : 'Desktop Chrome'], baseURL: 'http://127.0.0.1:3200', timezoneId: 'Asia/Seoul',
  actionTimeout: 10_000, navigationTimeout: 45_000, serviceWorkers: 'block', reducedMotion: 'reduce', trace: 'off', screenshot: 'off', video: 'off' },
});
