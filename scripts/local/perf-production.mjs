/** Persistent production artifact, isolated by worktree path. No dotenv reads. */
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isolatedEnv } from '../dev/with-isolated-env.mjs';
import { sourcePaths, assertNoEnvFiles, installOfflineHarness } from '../dev/isolated-workspace.mjs';
import { defaultFeatureFlags } from '../dev/e2e-servers.mjs';
import { root } from './common.mjs';
import { perfTarget } from './perf-sql.mjs';
import { withPerfLock } from './perf-lock.mjs';
import { symlinkSync } from 'node:fs';
import { assertLocalEnv } from '../../lib/env/local.mjs';
export const productionDirectory = (checkout = root) => join(tmpdir(), 'trip-record-p-prod-' + createHash('sha256').update(resolve(checkout)).digest('hex').slice(0, 16));
export function assertProductionEnv(env) {
  const urls = { NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:55621', SUPABASE_DB_URL: null,
    NEXT_PUBLIC_R2_PUBLIC_URL: 'http://127.0.0.1:55621/storage/v1/object/public/trip-photos',
    ALLOWED_ORIGINS: 'http://127.0.0.1:3200' };
  for (const [key, value] of Object.entries(urls)) {
    if (value !== null && env[key] !== value) throw new Error('LOCAL_PERF_PRODUCTION_ENV');
  }
  const db = new URL(env.SUPABASE_DB_URL);
  if (!['postgresql:', 'postgres:'].includes(db.protocol) || db.hostname !== '127.0.0.1' || db.port !== '55622' || db.pathname !== '/postgres' || db.username !== 'postgres' || db.search || db.hash) throw new Error('LOCAL_PERF_PRODUCTION_DB');
  if (env.NODE_ENV !== 'production' || env.NEXT_PUBLIC_LOCAL_AUTH || env.R2_ENDPOINT_OVERRIDE || env.SUPABASE_SERVICE_ROLE_KEY || env.MOCK_EXTERNAL_SERVICES !== 'false' || env.NEXT_PUBLIC_MOCK_EXTERNAL_SERVICES !== 'false') throw new Error('LOCAL_PERF_PRODUCTION_ENV');
  assertLocalEnv(env);
  return true;
}
export function productionEnv(s, parent = process.env) {
  const env = { ...isolatedEnv(parent), NODE_ENV: 'production', NEXT_PUBLIC_LOCAL_AUTH: '',
    NEXT_PUBLIC_SUPABASE_URL: s.API_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: s.ANON_KEY, SUPABASE_DB_URL: s.DB_URL,
    NEXT_PUBLIC_R2_PUBLIC_URL: 'http://127.0.0.1:55621/storage/v1/object/public/trip-photos',
    ALLOWED_ORIGINS: 'http://127.0.0.1:3200', MOCK_EXTERNAL_SERVICES: 'false', NEXT_PUBLIC_MOCK_EXTERNAL_SERVICES: 'false',
    ...Object.fromEntries(Object.keys(defaultFeatureFlags).map(key => [key, '1'])) };
  assertProductionEnv(env);
  return env;
}
export function assertBundleText(text) {
  // Check URL authorities, not arbitrary numbers/strings in minified framework code.
  const urls = text.match(/(?:https?|postgres(?:ql)?):(?:\\?\/){2}[^\s"'<>`\\)]+/g) ?? [];
  for (const raw of urls) {
    const value = raw.replaceAll('\\/', '/');
    if (/:(?:3000|5542\d|5552\d)(?:\D|$)/.test(value)) throw new Error('LOCAL_PERF_BUNDLE_FOREIGN_PORT');
    if (/supabase\.(?:co|in)/i.test(value)) throw new Error('LOCAL_PERF_BUNDLE_REMOTE_SUPABASE');
    if (/https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+/.test(value) && !/^http:\/\/127\.0\.0\.1:(?:55621|3200)(?:\/|$)/.test(value)) throw new Error('LOCAL_PERF_BUNDLE_FOREIGN_LOCAL_URL');
  }
  return /http:\/\/127\.0\.0\.1:55621/.test(text.replaceAll('\\/', '/'));
}
function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(e => {
    if (e.isSymbolicLink()) throw new Error('LOCAL_PERF_ARTIFACT_SYMLINK');
    const path = join(directory, e.name);
    return e.isDirectory() ? files(path) : [path];
  });
}
export function verifyBundle(directory = productionDirectory()) {
  const build = join(directory, '.next');
  const id = readFileSync(join(build, 'BUILD_ID'), 'utf8').trim();
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new Error('LOCAL_PERF_BUILD_ID');
  let client = false, server = false;
  const digest = createHash('sha256');
  for (const section of ['static', 'server']) for (const path of files(join(build, section)).sort()) {
    if (!/\.(?:js|json|html|rsc|txt)$/.test(path)) continue;
    const content = readFileSync(path);
    const found = assertBundleText(content.toString('utf8'));
    if (section === 'static') client ||= found; else server ||= found;
    digest.update(path.slice(build.length)).update(content);
  }
  if (!client || !server) throw new Error('LOCAL_PERF_BUNDLE_P_URL_MISSING');
  return { build_id: id, bundle_sha256: digest.digest('hex'), client_p: client, server_p: server };
}
function sourceFingerprint() {
  const hash = createHash('sha256');
  const visit = (path, name) => {
    if (lstatSync(path).isSymbolicLink()) throw new Error('LOCAL_PERF_SOURCE_SYMLINK');
    if (lstatSync(path).isDirectory()) {
      for (const entry of readdirSync(path).sort()) if (!entry.startsWith('.env')) visit(join(path, entry), name + '/' + entry);
    } else hash.update(name).update(readFileSync(path));
  };
  for (const name of sourcePaths) if (existsSync(join(root, name))) visit(join(root, name), name);
  return hash.digest('hex');
}
function publicEnvFingerprint(env) {
  return createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(env).filter(([key]) => key.startsWith('NEXT_PUBLIC_')).sort(([a], [b]) => a.localeCompare(b))))).digest('hex');
}
function productionHarness(directory) {
  const env = installOfflineHarness(directory);
  appendFileSync(join(directory, 'test-harness/network.cjs'), `
const pFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
 const target = new URL(typeof input === 'string' ? input : input.url ?? input);
 if (!['http://127.0.0.1:55621','http://127.0.0.1:3200'].includes(target.origin)) throw new Error('LOCAL_PERF_SERVER_FETCH_TARGET');
 return pFetch(input, init);
};
`);
  return env;
}
export function gitIdentity() {
  const git = args => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1024 * 1024 });
    if (r.status !== 0) throw new Error('LOCAL_PERF_GIT');
    return r.stdout.trim();
  };
  return { git_sha: git(['rev-parse', 'HEAD']), dirty: !!git(['status', '--porcelain', '--untracked-files=normal']) };
}
async function next(directory, args, env) {
  return new Promise((resolveCode, reject) => {
    const child = spawn(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), ...args], { cwd: directory, env, stdio: 'inherit' });
    const forward = signal => child.kill(signal);
    const interrupt = () => forward('SIGINT'), terminate = () => forward('SIGTERM');
    process.once('SIGINT', interrupt); process.once('SIGTERM', terminate);
    child.once('error', reject);
    child.once('exit', code => { process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', terminate); resolveCode(code ?? 1); });
  });
}
function safeArtifact(directory) {
  if (existsSync(directory) && lstatSync(directory).isSymbolicLink()) throw new Error('LOCAL_PERF_ARTIFACT_SYMLINK');
}
export async function buildProduction() {
  return withPerfLock(async () => {
    const s = perfTarget(), env = productionEnv(s), directory = productionDirectory();
    safeArtifact(directory);
    if (existsSync(join(directory, 'serving'))) throw new Error('LOCAL_PERF_ARTIFACT_IN_USE');
    // Only this task's known disposable path. Preserve previous metadata outside artifact.
    rmSync(directory, { recursive: true, force: true }); mkdirSync(directory, { mode: 0o700 });
    for (const path of sourcePaths) {
      const src = join(root, path);
      if (existsSync(src)) cpSync(src, join(directory, path), { recursive: true, filter: p => {
        const name = p.split('/').at(-1);
        if (name.startsWith('.env')) return false;
        if (lstatSync(p).isSymbolicLink()) throw new Error('LOCAL_PERF_SOURCE_SYMLINK');
        return true;
      } });
    }
    symlinkSync(join(root, 'node_modules'), join(directory, 'node_modules'));
    Object.assign(env, productionHarness(directory)); assertNoEnvFiles(directory);
    const started_at = new Date().toISOString(), identity = gitIdentity(), source_sha256 = sourceFingerprint();
    const command = ['node', 'node_modules/next/dist/bin/next', 'build', '--webpack'];
    if (await next(directory, ['build', '--webpack'], env)) throw new Error('LOCAL_PERF_BUILD_FAILED');
    const verified = verifyBundle(directory);
    const record = { schema: 1, ...verified, ...identity, command, NODE_ENV: env.NODE_ENV, mode: 'production', started_at,
      source_sha256, public_env_sha256: publicEnvFingerprint(env), api: s.API_URL, app: 'http://127.0.0.1:3200', artifact: directory };
    writeFileSync(join(directory, 'production.json'), JSON.stringify(record, null, 2) + '\n', { mode: 0o600 });
    console.log('PASS LOCAL_PERF_PRODUCTION_BUILD ' + verified.build_id);
    return record;
  });
}
export function verifiedProduction() {
  const directory = productionDirectory(); safeArtifact(directory);
  const record = JSON.parse(readFileSync(join(directory, 'production.json'), 'utf8'));
  const verified = verifyBundle(directory);
  if (record.mode !== 'production' || record.NODE_ENV !== 'production' || record.api !== 'http://127.0.0.1:55621' || record.app !== 'http://127.0.0.1:3200' || record.artifact !== directory || record.build_id !== verified.build_id || record.bundle_sha256 !== verified.bundle_sha256) throw new Error('LOCAL_PERF_ARTIFACT_DRIFT');
  if (record.source_sha256 !== sourceFingerprint()) throw new Error('LOCAL_PERF_ARTIFACT_SOURCE_DRIFT');
  if (record.git_sha !== gitIdentity().git_sha) throw new Error('LOCAL_PERF_ARTIFACT_SHA_DRIFT');
  return record;
}
export async function startProduction() {
  const state = await withPerfLock(async () => {
    const record = verifiedProduction(), directory = productionDirectory(), env = productionEnv(perfTarget());
    if (record.public_env_sha256 !== publicEnvFingerprint(env)) throw new Error('LOCAL_PERF_ARTIFACT_ENV_DRIFT');
    const lock = join(directory, 'serving'); mkdirSync(lock, { mode: 0o700 });
    try {
      Object.assign(env, productionHarness(directory));
      writeFileSync(join(directory, 'start.json'), JSON.stringify({ ...record, command: ['next', 'start', '--hostname', '127.0.0.1', '--port', '3200'], started_at: new Date().toISOString() }, null, 2) + '\n', { mode: 0o600 });
      return { directory, env, lock };
    } catch (error) { rmSync(lock, { recursive: true }); throw error; }
  });
  try { process.exitCode = await next(state.directory, ['start', '--hostname', '127.0.0.1', '--port', '3200'], state.env); }
  finally { rmSync(state.lock, { recursive: true }); }
}
