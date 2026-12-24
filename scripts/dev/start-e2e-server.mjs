import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runIsolated } from './with-isolated-env.mjs';
const port = process.argv[2];
if (!/^\d+$/.test(port ?? '')) throw new Error('Explicit test port required');
// Next 16.5 sends React debug data over HMR WebSockets. Disable that dev-only channel in the throwaway e2e snapshot only
// (the repository's next.config.ts is unchanged) to let Flight hydration finish.
const patchNextConfig = directory => {
  const configPath = join(directory, 'next.config.ts');
  const source = readFileSync(configPath, 'utf8');
  if (!source.includes('export default nextConfig;')) throw new Error('Unexpected next.config.ts shape; update the e2e patch');
  writeFileSync(configPath, source.replace('export default nextConfig;',
    `export default { ...nextConfig, env: { ...nextConfig.env, NEXT_PUBLIC_FEATURE_TRAVEL_BOOKINGS: '${process.argv[3] === '--travel' ? '1' : '0'}' }, devIndicators: false, agentRules: false, experimental: { ...nextConfig.experimental, agentUpgrade: false, reactDebugChannel: false } };`));
};
process.exitCode = await runIsolated([
  process.execPath, 'node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', port,
], { appEnv: 'test', purpose: process.argv[3] === '--travel' ? 'e2e-travel' : 'e2e', prepare: patchNextConfig });
