// Opt-in integration probe. All canaries/routes exist ONLY in disposable temp directories.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { sourcePaths, assertNoEnvFiles, workspaceDirectory } from './isolated-workspace.mjs';
import { runIsolated } from './with-isolated-env.mjs';

const root = resolve('.');
// Stable source path also bounds leftovers if this opt-in probe is SIGKILLed.
const fake = `${workspaceDirectory(root)}-probe-source`;
try { mkdirSync(fake, { mode: 0o700 }); }
catch (error) {
  if (error.code === 'EEXIST') throw new Error(`Probe source already exists; stop any probe, then remove ${fake}`);
  throw error;
}
let stage;
let stop;
let running;
try {
  for (const name of sourcePaths) {
    mkdirSync(resolve(fake, name, '..'), { recursive: true });
    try { cpSync(join(root, name), join(fake, name), { recursive: true, dereference: false, filter: path => !basename(path).startsWith('.env') && !['.next', 'node_modules', '.git', '.temp'].includes(basename(path)) }); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  symlinkSync(join(root, 'node_modules'), join(fake, 'node_modules'), 'dir');
  for (const name of ['.env', '.env.local', '.env.development', '.env.development.local', '.env.production', '.env.test']) {
    writeFileSync(join(fake, name), 'CANARY_UNLISTED_SECRET=fake-canary-123\nNEXT_PUBLIC_SUPABASE_URL=https://fake-prod.supabase.co\nR2_SECRET_ACCESS_KEY=fake\n');
  }
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const probePath = '/api/isolation-probe';
  const route = marker => `export const dynamic = 'force-dynamic'; export function GET() { return Response.json({ marker: '${marker}', url: process.env.NEXT_PUBLIC_SUPABASE_URL, secret: process.env.CANARY_UNLISTED_SECRET ?? null, parent: process.env.CANARY_PARENT_SECRET ?? null, r2: process.env.R2_SECRET_ACCESS_KEY ?? null }); }`;
  // The route is created only inside the FINAL child workspace, never in this checkout.
  process.env.CANARY_PARENT_SECRET = 'parent-canary-456';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fake-prod.supabase.co';
  running = runIsolated([process.execPath, 'node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', String(port)], {
    root: fake, watch: true,
    onSpawn(terminate) { stop = terminate; },
    prepare(directory) {
      stage = directory;
      mkdirSync(join(directory, 'app/api/isolation-probe'), { recursive: true });
      writeFileSync(join(directory, 'app/api/isolation-probe/route.ts'), route('initial'));
    },
  });
  let ended = false;
  running.finally(() => { ended = true; }).catch(() => {});
  // Prevent the source mirror from deleting the temporary probe; keep its source ONLY in fake root.
  mkdirSync(join(fake, 'app/api/isolation-probe'), { recursive: true });
  writeFileSync(join(fake, 'app/api/isolation-probe/route.ts'), route('initial'));
  const waitFor = async marker => {
    const deadline = Date.now() + 150_000;
    while (Date.now() < deadline && !ended) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}${probePath}`, { signal: AbortSignal.timeout(1500) });
        if (response.ok) {
          const data = await response.json();
          if (data.marker === marker) return data;
        }
      } catch { /* Startup/recompile is expected. */ }
      await delay(500);
    }
    throw new Error('Next runtime probe timed out');
  };
  const data = await waitFor('initial');
  assert.equal(data.url, 'http://127.0.0.1:54321');
  assert.equal(data.secret, null);
  assert.equal(data.parent, null);
  assert.equal(data.r2, '');
  assertNoEnvFiles(stage);
  writeFileSync(join(fake, 'app/api/isolation-probe/route.ts'), route('hot-reloaded'));
  assert.equal((await waitFor('hot-reloaded')).marker, 'hot-reloaded');
  console.log('PASS: real Next dev runtime excludes env-file/parent canaries; source edits hot reload.');
  stop();
  assert.equal(await running, 0);
  stop = undefined;
} finally {
  if (stop) stop();
  if (running) await running.catch(() => {});
  if (stage) rmSync(stage, { recursive: true, force: true });
  rmSync(fake, { recursive: true, force: true });
}
