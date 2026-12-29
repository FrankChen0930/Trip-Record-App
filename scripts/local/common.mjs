import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, lstatSync, readdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isolatedEnv } from '../dev/with-isolated-env.mjs';
import { loadLayer } from '../staging/common.mjs';
export const root = resolve(new URL('../../', import.meta.url).pathname);
export const cli = join(root, 'node_modules/.bin/supabase');
export const excluded = 'studio,postgres-meta,logflare,vector,edge-runtime,imgproxy,mailpit,supavisor';
export function guard(env = process.env) {
  if (env.TRIP_RECORD_EXPECTED_ENV === 'production' || env.VERCEL_ENV) throw new Error('LOCAL_ENV_REFUSED');
}
export function options(args = process.argv.slice(2), allowed = []) {
  const result = { layer: 'b', port: 3000 };
  const seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (seen.has(key)) throw new Error('LOCAL_ARGUMENTS');
    seen.add(key);
    if (key === '--layer') result.layer = args[++i];
    else if (key === '--port') result.port = Number(args[++i]);
    else if (allowed.includes(key)) result[key.slice(2)] = true;
    else throw new Error('LOCAL_ARGUMENTS');
  }
  if (!['b', 'c', 'p', 'u'].includes(result.layer) || !Number.isInteger(result.port) || result.port < 1024 || result.port > 65535) throw new Error('LOCAL_ARGUMENTS');
  if (result.layer === 'p') {
    if (!seen.has('--port')) result.port = 3200;
    if (result.port !== 3200) throw new Error('LOCAL_PERF_APP_PORT');
  }
  if (result.layer === 'u') {
    if (!seen.has('--port')) result.port = 3300;
    if (result.port !== 3300) throw new Error('LOCAL_UIUX_APP_PORT');
  }
  return result;
}
export function instance(layer) {
  if (!['b', 'c', 'p', 'u'].includes(layer)) throw new Error('LOCAL_LAYER');
  const base = { b: 55420, c: 55520, p: 55620, u: 55720 }[layer];
  return { layer, id: `trip-record-local-${layer}`, base, directory: join(root, '.local-supabase', layer), api: `http://127.0.0.1:${base + 1}` };
}
export function loopback(value, protocols = ['http:', 'https:']) {
  let url;
  try { url = new URL(value); } catch { throw new Error('LOCAL_URL'); }
  if (!protocols.includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname) || url.search || url.hash || (protocols.includes('http:') && (url.username || url.password))) throw new Error('LOCAL_URL');
  return url;
}
// Never inherit cloud credentials, Docker contexts, CLI profiles or dotenv selectors.
export function toolEnv() {
  const env = isolatedEnv(process.env);
  assertSafeDirectory(join(root, '.local-supabase'));
  const home = join(root, '.local-supabase', 'tool-home');
  mkdirSync(home, { recursive: true, mode: 0o700 });
  return { PATH: env.PATH, HOME: home, LANG: env.LANG, SUPABASE_TELEMETRY_DISABLED: '1', DOCKER_HOST: 'unix:///var/run/docker.sock' };
}
export function run(command, args, extra = {}) {
  const result = spawnSync(command, args, { cwd: root, env: toolEnv(), encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024, ...extra });
  if (result.error || result.status !== 0) {
    if (process.env.LOCAL_DEBUG === '1' && command === 'psql') console.error(String(result.stderr).split('\n').filter(l => /ERROR|CONTEXT/.test(l)).join('\n').slice(0, 600));
    throw new Error('LOCAL_COMMAND_FAILED');
  }
  return result.stdout ?? '';
}
export function assertSafeDirectory(directory) {
  if (!existsSync(directory)) return;
  if (lstatSync(directory).isSymbolicLink()) throw new Error('LOCAL_SYMLINK');
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.env') || entry.isSymbolicLink()) throw new Error('LOCAL_WORKDIR_UNSAFE');
    if (entry.isDirectory()) assertSafeDirectory(join(directory, entry.name));
  }
}
export function configFor(layer, port = layer === 'u' ? 3300 : layer === 'p' ? 3200 : 3000) {
  if (layer === 'p' && port !== 3200) throw new Error('LOCAL_PERF_APP_PORT');
  if (layer === 'u' && port !== 3300) throw new Error('LOCAL_UIUX_APP_PORT');
  const { id, base } = instance(layer);
  return `# Generated LOCAL ONLY. Never link this project. No automatic repository SQL.
project_id = "${id}"
[api]
enabled = true
port = ${base + 1}
schemas = ["public"]
extra_search_path = ["public", "extensions"]
max_rows = 1000
[db]
port = ${base + 2}
shadow_port = ${base}
major_version = 17
[db.migrations]
enabled = false
schema_paths = []
[db.seed]
enabled = false
sql_paths = []
[db.pooler]
enabled = false
port = ${base + 9}
[auth]
enabled = true
site_url = "http://127.0.0.1:${port}"
additional_redirect_urls = []
enable_signup = false
[auth.email]
enabled = true
enable_confirmations = false
[storage]
enabled = true
file_size_limit = "50MiB"
[storage.s3_protocol]
enabled = true
[storage.vector]
enabled = false
[realtime]
enabled = true
[studio]
enabled = false
port = ${base + 3}
[analytics]
enabled = false
port = ${base + 7}
[edge_runtime]
enabled = false
[local_smtp]
enabled = false
port = ${base + 4}
`;
}
export function prepareWorkdir(layer, port) {
  const info = instance(layer);
  assertSafeDirectory(join(root, '.local-supabase'));
  const directory = join(info.directory, 'supabase');
  mkdirSync(join(directory, 'migrations'), { recursive: true, mode: 0o700 });
  if (readdirSync(join(directory, 'migrations')).length) throw new Error('LOCAL_MIGRATIONS_NOT_EMPTY');
  const config = configFor(layer, port);
  // Refuse config drift: a previous stack may still be using this configuration.
  const file = join(directory, 'config.toml');
  if (existsSync(file) && readFileSync(file, 'utf8') !== config) throw new Error('LOCAL_CONFIG_DRIFT_RESET_REQUIRED');
  writeFileSync(file, config, { mode: 0o600 });
  return info;
}
export function parseStatus(text, layer) {
  const values = {};
  for (const line of text.split('\n')) {
    const match = /^([A-Z][A-Z0-9_]*)="([^"\r\n]*)"\s*$/.exec(line);
    if (match) values[match[1]] = match[2];
  }
  const info = instance(layer);
  const api = loopback(values.API_URL);
  const db = loopback(values.DB_URL, ['postgres:', 'postgresql:']);
  if (api.origin !== info.api || api.pathname !== '/' || Number(db.port) !== info.base + 2 || db.pathname !== '/postgres' || db.username !== 'postgres') throw new Error('LOCAL_STATUS_TARGET');
  if (!values.ANON_KEY || !values.SERVICE_ROLE_KEY) throw new Error('LOCAL_STATUS_KEYS');
  if (values.S3_PROTOCOL_ACCESS_KEY_ID || values.S3_PROTOCOL_ACCESS_KEY_SECRET) {
    if (!values.S3_PROTOCOL_ACCESS_KEY_ID || !values.S3_PROTOCOL_ACCESS_KEY_SECRET) throw new Error('LOCAL_S3_KEYS');
  }
  return values;
}
export function status(layer) {
  assertSafeDirectory(join(root, '.local-supabase'));
  assertSafeDirectory(instance(layer).directory);
  const config = readFileSync(join(instance(layer).directory, 'supabase/config.toml'), 'utf8');
  if (!config.includes(`\nproject_id = "${instance(layer).id}"\n`)) throw new Error('LOCAL_PROJECT_ID');
  return parseStatus(run(cli, ['status', '--workdir', instance(layer).directory, '-o', 'env', '--override-name', 'api.url=API_URL', '--override-name', 'db.url=DB_URL', '--override-name', 'auth.anon_key=ANON_KEY', '--override-name', 'auth.service_role_key=SERVICE_ROLE_KEY', '--override-name', 'storage.s3_access_key_id=S3_PROTOCOL_ACCESS_KEY_ID', '--override-name', 'storage.s3_secret_access_key=S3_PROTOCOL_ACCESS_KEY_SECRET', '--override-name', 'storage.s3_region=S3_PROTOCOL_REGION']), layer);
}
/** libpq expands a URI only when passed as an argument, never from PGDATABASE. Keep it out of argv. */
export function pgEnv(connection) {
  const url = loopback(connection, ['postgres:', 'postgresql:']);
  return { PGHOST: url.hostname, PGPORT: url.port, PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: decodeURIComponent(url.pathname.slice(1)) };
}
export function sql(connection, text, { readonly = false } = {}) {
  loopback(connection, ['postgres:', 'postgresql:']);
  return run('psql', ['-X', '--no-password', '-qAt', '-v', 'ON_ERROR_STOP=1', '-f', '-'], {
    env: { ...toolEnv(), ...pgEnv(connection), PGAPPNAME: 'trip-record-local', PGCONNECT_TIMEOUT: '10', PGSSLMODE: 'disable', PGOPTIONS: `-c statement_timeout=60000 -c lock_timeout=10000${readonly ? ' -c default_transaction_read_only=on' : ''}` }, input: text,
  });
}
export async function layerPlan(layer, optional = false) {
  const manifest = await loadLayer(layer === 'b' ? 'hotfix_baseline' : 'upgrade');
  if (manifest.blocked.length) throw new Error('LOCAL_LAYER_BLOCKED');
  const files = [...manifest.files];
  if (optional) for (const step of manifest.optional) files.splice(files.findIndex(e => e.path === step.before), 0, ...step.files);
  if (files.some(e => (/unlock|rollback/i.test(e.path) || /hotfix\/[^/]*00300/.test(e.path)))) throw new Error('LOCAL_UNSAFE_PLAN');
  return files;
}
/**
 * @param {string} api
 * @param {string} path
 * @param {string} key
 * @param {{ token?: string, method?: string, body?: unknown }} [options]
 */
export async function request(api, path, key, { token = key, method = 'GET', body } = {}) {
  loopback(api);
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error('LOCAL_REQUEST_PATH');
  const response = await fetch(api + path, { method, headers: { apikey: key, Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(15000) });
  return response;
}
export function entry(main) {
  if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === main.url) {
    Promise.resolve().then(() => { guard(); return main.run(); }).catch(error => {
      // External errors can contain passwords/URLs/SQL rows. Only our fixed error codes are public.
      console.error(/^LOCAL_[A-Z0-9_]+$/.test(error.message) ? error.message : 'LOCAL_FAILED');
      process.exitCode = 1;
    });
  }
}
