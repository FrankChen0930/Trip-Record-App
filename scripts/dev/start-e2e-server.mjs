// Test-only snapshot: Next must never discover this checkout's real .env files.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
const root = resolve('.');
// Bounded disk use: Playwright may SIGKILL this process, so the exit cleanup below can be
// skipped. Prune stale snapshots (each ~100 MB with .next cache) before creating a new one.
for (const name of readdirSync(tmpdir())) {
  if (name.startsWith('trip-record-e2e-')) rmSync(join(tmpdir(), name), { recursive: true, force: true });
}
const stage = mkdtempSync(join(tmpdir(), 'trip-record-e2e-'));
const allowed = ['app', 'components', 'features', 'lib', 'stores', 'public', 'scripts/dev/with-isolated-env.mjs', 'scripts/dev/isolated-build.mjs', 'scripts/guard/test-database.mjs', 'package.json', 'tsconfig.json', 'next.config.ts', 'postcss.config.mjs', '.env.example'];
for (const name of allowed) {
  if (name.includes('/') || readdirSync(root).includes(name)) {
    mkdirSync(join(stage, name, '..'), { recursive: true });
    cpSync(join(root, name), join(stage, name), { recursive: true, filter: source => !basename(source).startsWith('.env') || source === join(root, '.env.example') });
  }
}
// Test-only dev indicator conflicts with the app's lower-left theme button.
// Keep runtime error overlays enabled. Next 16.5 React debug data uses HMR
// WebSockets; disable that channel only in this throwaway snapshot.
cpSync(join(stage, 'next.config.ts'), join(stage, 'next.base.config.ts'));
writeFileSync(join(stage, 'next.config.ts'), "import base from './next.base.config'; export default { ...base, devIndicators: false, agentRules: false, experimental: { ...base.experimental, agentUpgrade: false, reactDebugChannel: false } };\n");
symlinkSync(join(root, 'node_modules'), join(stage, 'node_modules'), 'dir');
mkdirSync(join(stage, 'test-harness'));
// Next's internal test hook avoids server-side Google font downloads.
writeFileSync(join(stage, 'test-harness/fonts.cjs'), 'module.exports = new Proxy({}, { get: () => "@font-face { font-family: MockOffline; src: local(Arial); font-weight: 100 900; }" });');
// Fail closed for server-side fetches too; browser interception alone cannot protect API handlers.
writeFileSync(join(stage, 'test-harness/network.cjs'), `
const original = globalThis.fetch;
globalThis.fetch = (input, init) => {
 const url = new URL(typeof input === 'string' ? input : input.url ?? input);
 if (!['127.0.0.1','localhost'].includes(url.hostname)) throw new Error('E2E external fetch denied');
 return original(input, { ...init, redirect: 'error' });
};
`);
const port = process.argv[2];
if (!/^\d+$/.test(port ?? '')) throw new Error('Explicit test port required');
// Wrapper discards inherited secrets; env assignments occur INSIDE the wrapper.
const child = spawn(process.execPath, ['scripts/dev/with-isolated-env.mjs', '--', 'env',
  `NEXT_FONT_GOOGLE_MOCKED_RESPONSES=${join(stage, 'test-harness/fonts.cjs')}`,
  `NODE_OPTIONS=--require=${join(stage, 'test-harness/network.cjs')}`,
  process.execPath, join(root, 'node_modules/next/dist/bin/next'), 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', port],
{ cwd: stage, stdio: 'inherit' });
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => child.kill(signal));
child.once('exit', code => { rmSync(stage, { recursive: true, force: true }); process.exitCode = code ?? 1; });
