import { pathToFileURL } from 'node:url';
import { e2eServers } from './e2e-servers.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runIsolated } from './with-isolated-env.mjs';
// Next 16.5 sends React debug data over HMR WebSockets. Disable that dev-only channel in the throwaway e2e snapshot only
// (the repository's next.config.ts is unchanged) to let Flight hydration finish.
const patchNextConfig = directory => {
  // Inject a timer host only in this disposable copy. Tests can drive deferred
  // session tasks without freezing routing/query timers or altering the production
  // scheduler's identity checks, abort listener, callback or cancellation logic.
  const boundaryPath = join(directory, 'features/auth/sessionBoundary.ts');
  const boundarySource = readFileSync(boundaryPath, 'utf8');
  const timerSites = ['clearTimeout(timer)', 'const timer = setTimeout('];
  for (const site of timerSites) {
    if (boundarySource.split(site).length !== 2) throw new Error(`E2E timer injection requires one ${site}`);
  }
  writeFileSync(boundaryPath, boundarySource
    .replace('clearTimeout(timer)', 'sessionTaskTimers().clearTimeout(timer)')
    .replace('const timer = setTimeout(', 'const timer = sessionTaskTimers().setTimeout(')
    + `\nfunction sessionTaskTimers() {
    return (globalThis as typeof globalThis & {
      __e2eSessionTaskClock?: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'>
    }).__e2eSessionTaskClock ?? globalThis;
  }\n`);

  const configPath = join(directory, 'next.config.ts');
  const source = readFileSync(configPath, 'utf8');
  if (!source.includes('export default nextConfig;')) throw new Error('Unexpected next.config.ts shape; update the e2e patch');
  writeFileSync(configPath, source.replace('export default nextConfig;',
    'export default { ...nextConfig, devIndicators: false, agentRules: false, experimental: { ...nextConfig.experimental, agentUpgrade: false, reactDebugChannel: false } };'));
};
export async function startE2EServer(port, purpose = 'e2e', { onSpawn } = {}) {
  if (!e2eServers.some(server => server.purpose === purpose) && purpose !== 'demo-mock') throw new Error('Unknown E2E server purpose');
  if (!/^\d+$/.test(String(port)) || Number(port) < 1 || Number(port) > 65535) throw new Error('Explicit test port required');
  return runIsolated([
    process.execPath, 'node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', port,
  ], { appEnv: 'test', purpose, prepare: patchNextConfig, onSpawn });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length > 4) throw new Error('Unexpected server arguments');
  process.exitCode = await startE2EServer(process.argv[2], process.argv[3]);
}
