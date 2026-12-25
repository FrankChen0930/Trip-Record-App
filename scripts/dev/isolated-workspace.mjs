import { isolationPurposes } from './e2e-servers.mjs';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

// Deliberately exclude dotenv catalogues too. Never inspect their contents.
export const sourcePaths = [
  'app', 'components', 'features', 'lib', 'stores', 'public', 'scripts',
  'tests/e2e', 'tests/helpers', // scripts/demo reuses the mock backend; Next type-checks both.
  'package.json', 'tsconfig.json', 'tsconfig.check.json', 'env.check.d.ts',
  'next-env.d.ts', 'next.config.ts', 'postcss.config.mjs',
  'supabase/config.jsonc', 'supabase/migrations', 'supabase/seed.sql', 'supabase/local-storage.sql',
];
const excluded = name => name.startsWith('.env') || ['node_modules', '.next', '.git', '.temp'].includes(name);

export function assertNoEnvFiles(directory, dependencyPath = join(directory, 'node_modules')) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.env')) throw new Error('Isolated workspace contains a forbidden env file');
    if (join(directory, entry.name) === dependencyPath && entry.isSymbolicLink()) continue; // Installed dependencies are trusted.
    if (entry.isSymbolicLink()) throw new Error('Isolated workspace contains a forbidden symlink');
    if (entry.isDirectory()) assertNoEnvFiles(join(directory, entry.name), dependencyPath);
  }
}

function syncPath(source, target) {
  const stat = lstatSync(source);
  if (stat.isSymbolicLink()) throw new Error('Source symlinks are refused by isolation');
  if (stat.isDirectory()) {
    mkdirSync(target, { recursive: true });
    const names = readdirSync(source).filter(name => !excluded(name));
    for (const name of readdirSync(target)) if (!names.includes(name)) rmSync(join(target, name), { recursive: true, force: true });
    for (const name of names) syncPath(join(source, name), join(target, name));
  } else if (stat.isFile()) {
    if (!existsSync(target) || readFileSync(target).compare(readFileSync(source)) !== 0) {
      mkdirSync(resolve(target, '..'), { recursive: true });
      cpSync(source, target);
    }
  } else throw new Error('Special source files are refused by isolation');
}

export function workspaceDirectory(root, purpose = 'command') {
  if (!isolationPurposes.includes(purpose)) throw new Error('Invalid isolation purpose');
  const key = createHash('sha256').update(resolve(root)).digest('hex').slice(0, 16);
  return join(tmpdir(), `trip-record-isolated-${key}-${purpose}`);
}

function lockWorkspace(directory) {
  const lock = `${directory}.lock`;
  try { mkdirSync(lock, { mode: 0o700 }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const reaper = `${lock}.reap`;
    mkdirSync(reaper, { mode: 0o700 }); // Another reclaimer (or interrupted reclaim) means refusal.
    try {
      // Never remove a live or unreadable lock. SIGKILL leftovers can be reclaimed.
      const pid = Number(readFileSync(join(lock, 'pid'), 'utf8'));
      if (!Number.isInteger(pid) || pid <= 0) throw new Error('Invalid isolation lock');
      try { process.kill(pid, 0); } catch (error) {
        if (error.code !== 'ESRCH') throw error;
        // A killed wrapper may leave its detached Next/npm process group alive.
        if (existsSync(join(lock, 'child'))) {
          const group = Number(readFileSync(join(lock, 'child'), 'utf8'));
          if (!Number.isInteger(group) || group === 0) throw new Error('Invalid isolation child lock');
          try { process.kill(group, 0); throw new Error('Isolated child is still running'); }
          catch (childError) { if (childError.code !== 'ESRCH') throw childError; }
        }
        rmSync(lock, { recursive: true });
        mkdirSync(lock, { mode: 0o700 });
      }
      if (existsSync(join(lock, 'pid'))) throw new Error('Isolated workspace is already in use');
      writeFileSync(join(lock, 'pid'), String(process.pid));
    } finally { rmSync(reaper, { recursive: true, force: true }); }
  }
  writeFileSync(join(lock, 'pid'), String(process.pid));
  return {
    release: () => rmSync(lock, { recursive: true, force: true }),
    registerChild: pid => writeFileSync(join(lock, 'child'), String(pid)),
  };
}


export function removeIdleWorkspace(root, purpose) {
  const directory = workspaceDirectory(root, purpose);
  const { release } = lockWorkspace(directory);
  try { rmSync(directory, { recursive: true, force: true }); }
  finally { release(); }
}

export function prepareWorkspace(root, { purpose = 'command' } = {}) {
  root = resolve(root);
  const directory = workspaceDirectory(root, purpose);
  const { release, registerChild } = lockWorkspace(directory);
  try {
    // One bounded workspace per checkout/purpose; discard old caches on every launch.
    if (existsSync(directory)) assertNoEnvFiles(directory);
    rmSync(directory, { recursive: true, force: true });
    mkdirSync(directory, { mode: 0o700 });
    const sync = () => {
      for (const name of sourcePaths) {
        const source = join(root, name), target = join(directory, name);
        if (existsSync(source)) syncPath(source, target);
        else rmSync(target, { recursive: true, force: true });
      }
    };
    sync();
    symlinkSync(join(root, 'node_modules'), join(directory, 'node_modules'), 'dir');
    assertNoEnvFiles(directory);
    return { directory, sync, release, registerChild };
  } catch (error) { release(); throw error; }
}

// Used only by local CLI entrypoints already executing inside the wrapper's workspace.
export function isWorkspace(root) {
  const match = /^trip-record-isolated-[a-f0-9]{16}-([a-z0-9-]+)$/.exec(basename(resolve(root)));
  return !!match && isolationPurposes.includes(match[1]) && resolve(root, '..') === resolve(tmpdir());
}

export function installOfflineHarness(directory) {
  const harness = join(directory, 'test-harness');
  mkdirSync(harness, { recursive: true });
  writeFileSync(join(harness, 'fonts.cjs'), 'module.exports = new Proxy({}, { get: () => "@font-face { font-family: MockOffline; src: local(Arial); font-weight: 100 900; }" });');
  writeFileSync(join(harness, 'network.cjs'), `
const allowed = host => ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host);
const check = host => { if (!allowed(host)) throw new Error('Isolated external network denied'); };
const originalFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
 const url = new URL(typeof input === 'string' ? input : input.url ?? input);
 check(url.hostname);
 return originalFetch(input, { ...init, redirect: 'error' });
};
const net = require('node:net');
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
 const options = Array.isArray(args[0]) ? args[0][0] : args[0];
 if (typeof options === 'object' && options !== null) {
   if (!options.path) check(options.host ?? 'localhost');
 } else if (typeof options === 'number') check(typeof args[1] === 'string' ? args[1] : 'localhost');
 return connect.apply(this, args);
};
`);
  return {
    NEXT_FONT_GOOGLE_MOCKED_RESPONSES: join(harness, 'fonts.cjs'),
    NODE_OPTIONS: `--require=${JSON.stringify(join(harness, 'network.cjs'))}`,
  };
}
