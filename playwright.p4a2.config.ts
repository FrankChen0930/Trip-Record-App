import { defineConfig, devices } from '@playwright/test';
if (process.env.LOCAL_LAYER !== 'p' || process.env.LOCAL_APP_URL !== 'http://127.0.0.1:3200' || process.env.PERF_MODE !== 'production' || !process.env.PERF_OUTPUT) throw new Error('LOCAL_PERF_PRODUCTION_TARGET');
const device = process.env.LOCAL_PERF_DEVICE;
if (device !== 'desktop-chromium' && device !== 'mobile-pixel') throw new Error('LOCAL_PERF_DEVICE');
export default defineConfig({
 testDir: './tests/local', testMatch: 'p-perf.spec.ts', fullyParallel: false, workers: 1, retries: 0,
 timeout: 720_000, expect: { timeout: 15_000 }, reporter: [['list']], outputDir: `${process.env.PERF_OUTPUT}/playwright-${device}`,
 use: { ...devices[device === 'mobile-pixel' ? 'Pixel 7' : 'Desktop Chrome'], baseURL: 'http://127.0.0.1:3200', timezoneId: 'Asia/Seoul',
  actionTimeout: 10_000, navigationTimeout: 45_000, serviceWorkers: 'block', reducedMotion: 'reduce', trace: 'off', screenshot: 'off', video: 'off' },
});
