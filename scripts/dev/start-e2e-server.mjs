import { runIsolated } from './with-isolated-env.mjs';
const port = process.argv[2];
if (!/^\d+$/.test(port ?? '')) throw new Error('Explicit test port required');
process.exitCode = await runIsolated([
  process.execPath, 'node_modules/next/dist/bin/next', 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', port,
], { appEnv: 'test', purpose: 'e2e' });
