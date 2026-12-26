import { defineConfig } from '@playwright/test';
import home from './playwright.home.config';

// Synthetic all-feature snapshot; run only under the shared browser lock.
export default defineConfig({
  ...home,
  testMatch: /phase4a-final\.ts/,
  projects: [{ name: 'phase4a-final', use: { viewport: { width: 390, height: 900 } } }],
  outputDir: 'test-results/phase4a/final-traces',
  reporter: [['list'], ['json', { outputFile: 'test-results/phase4a/final-results.json' }]],
});
