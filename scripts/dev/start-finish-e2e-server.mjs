import { runIsolated } from './with-isolated-env.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [port] = process.argv.slice(2);
if (process.argv.length !== 3 || !/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535 || Number(port) === 3000) throw new Error('Explicit isolated test port required');
// The existing home purpose enables the tested UI features in a disposable synthetic snapshot.
// No dotenv files, real Supabase, external services or live checkout are used.
process.exitCode = await runIsolated(['bash', '-c', `npm run build -- --webpack && npm run start -- --hostname 127.0.0.1 --port ${port}`], {
  appEnv: 'test', purpose: 'e2e-home',
  prepare(directory) {
    const file = join(directory, 'next.config.ts');
    const source = readFileSync(file, 'utf8');
    if (!source.includes('export default nextConfig;')) throw new Error('Unexpected Next config');
    writeFileSync(file, source.replace('export default nextConfig;', 'export default { ...nextConfig, agentRules: false, experimental: { ...nextConfig.experimental, agentUpgrade: false, reactDebugChannel: false } };'));
  },
});
