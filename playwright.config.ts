import { defineConfig, devices } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { e2eServers } from './scripts/dev/e2e-servers.mjs';
import { e2ePorts } from './scripts/dev/e2e-ports.mjs';

const ports = e2ePorts(process.env, () => execFileSync(process.execPath, ['-e', "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})"], { encoding: 'utf8' }).trim());
process.env.LD_LIBRARY_PATH = '/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu';
const { port } = ports;
const flaggedServers = e2eServers.filter(server => server.testMatch);
const flaggedTests = [...flaggedServers.map(server => server.testMatch!), /demo-mock\.spec\.ts/, /integrated-finish\.spec\.ts/];
const local = process.env.E2E_LAYER === 'local';
// Opt-in bounded run: start only the snapshots used by requested projects.
const selectedProjects = process.env.TRIP_E2E_PROJECTS?.split(',');
const baseProjects = ['desktop-chromium', 'mobile-pixel', 'mobile-iphone'];
if (selectedProjects?.some(name => ![...baseProjects, 'demo-smoke', 'travel-desktop', ...flaggedServers.map(s => s.name)].includes(name))) throw new Error('Unknown E2E project selection');
// Base specs use membership (voting) and travel (wallet/expense) snapshots.
const selectedServers = selectedProjects ? e2eServers.filter(s => s.name === 'default' ? selectedProjects.some(name => baseProjects.includes(name)) : (selectedProjects.includes(s.name)||(s.name==='phase1-management'&&selectedProjects.some(name => baseProjects.includes(name)))||(s.name==='travel-mobile'&&selectedProjects.some(name => name === 'travel-desktop' || baseProjects.includes(name))))) : e2eServers;
export default defineConfig({
  testDir: local ? './tests/e2e-local' : './tests/e2e',
  fullyParallel: false, workers: 1, retries: 0, timeout: 45_000,
  expect: { timeout: 10_000 },
  outputDir: local ? 'test-results/local' : 'test-results/mock',
  reporter: [['list'], ['json', { outputFile: local ? 'test-results/local-results.json' : 'test-results/mock-results.json' }]],
  use: { baseURL: `http://127.0.0.1:${port}`, serviceWorkers: 'block', trace: 'retain-on-failure', screenshot: 'only-on-failure', reducedMotion: 'reduce' },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: flaggedTests },
    { name: 'mobile-pixel', use: { ...devices['Pixel 7'], defaultBrowserType: 'chromium' }, testIgnore: flaggedTests },
    { name: 'mobile-iphone', use: { ...devices['iPhone 14'], defaultBrowserType: 'chromium' }, testIgnore: flaggedTests },
    ...(!local ? [{name:'demo-smoke',testMatch:/demo-mock\.spec\.ts/}] : []),
    ...(!local ? [{name:'travel-desktop',testMatch:/travel\.spec\.ts/,use:{...devices['Desktop Chrome'],baseURL:`http://127.0.0.1:${ports.travelPort}`}}] : []),
    ...(!local ? flaggedServers.map(server => ({ name: server.name, testMatch: server.testMatch, use: { ...devices[server.device], defaultBrowserType: 'chromium' as const, viewport: { width: 390, height: 844 }, baseURL: `http://127.0.0.1:${ports[server.portKey]}` } })) : []),
  ],
  webServer: local ? undefined : selectedServers.map(server => ({
    command: `node scripts/dev/start-e2e-server.mjs ${ports[server.portKey]} ${server.purpose}`,
    url: `http://127.0.0.1:${ports[server.portKey]}`,
    reuseExistingServer: false, timeout: 180_000,
  })),
});
