import { runIsolated } from './with-isolated-env.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const [port, mode = 'dev'] = process.argv.slice(2);
if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535 || !['dev', 'baseline', 'production'].includes(mode)) throw new Error('Explicit isolated test port and mode required');
const prepare = directory => {
  if (mode === 'baseline') {
    for (const name of ['app/trip/[id]/page.tsx', 'features/travel/TodayCard.tsx']) {
      writeFileSync(join(directory, name), execFileSync('git', ['show', `d8fa530:${name}`]));
    }
  }
  const file = join(directory, 'next.config.ts');
  const source = readFileSync(file, 'utf8');
  writeFileSync(file, source.replace('export default nextConfig;', `export default { ...nextConfig, ${mode !== 'dev' ? 'devIndicators: { position: "bottom-left" },' : ''} agentRules: false, experimental: { ...nextConfig.experimental, agentUpgrade: false, reactDebugChannel: false } };`));
};
// Both commands run in the same guarded disposable snapshot; no dotenv files,
// external services, port 3000 or Supabase process is used.
const args = mode === 'production'
  ? ['bash', '-c', `npm run build -- --webpack && npm run start -- --hostname 127.0.0.1 --port ${port}`, 'build']
  : [process.execPath, 'node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', port];
process.exitCode = await runIsolated(args, { appEnv: 'test', purpose: 'e2e-home', prepare });
