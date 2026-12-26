import { defineConfig } from '@playwright/test';
import home from './playwright.home.config';

// Production build with synthetic requests only; serialize via /tmp/trip-e2e.lock.
export default defineConfig({
  ...home,
  testMatch: /integrated-finish\.spec\.ts/,
  projects: [{ name: 'integrated-production', use: { viewport: { width: 390, height: 844 } } }],
  timeout: 120_000,
  outputDir: 'test-results/finish/traces',
  reporter: [['list'], ['json', { outputFile: 'test-results/finish/integrated-results.json' }]],
  webServer: { ...home.webServer as object,
    command: `node scripts/dev/start-finish-e2e-server.mjs ${process.env.TRIP_HOME_PORT}`,
  },
});
