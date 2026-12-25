import { readFile } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
export const root = resolve(new URL('../../', import.meta.url).pathname);
export const layers = ['legacy_baseline', 'hotfix_baseline', 'upgrade'];
const refPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const fail = name => { throw new Error(name); };
export function parseArgs(args) {
  const options = { forbid: [] };
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (['--dry-run', '--allow-partial'].includes(key)) {
      if (options[key.slice(2)]) fail('CLI_ARGUMENTS');
      options[key.slice(2)] = true;
    } else if (['--target', '--project-ref', '--forbid-ref', '--layer', '--from'].includes(key)) {
      const value = args[++i];
      if (!value || value.startsWith('--')) fail('CLI_ARGUMENTS');
      if (key === '--forbid-ref') options.forbid.push(value);
      else { if (options[key.slice(2)]) fail('CLI_ARGUMENTS'); options[key.slice(2)] = value; }
    } else fail('CLI_ARGUMENTS');
  }
  return options;
}
export function guard(options, env) {
  if (env.VERCEL_ENV === 'production') fail('VERCEL_ENV');
  if (options.target !== 'staging') fail('TARGET');
  const ref = options['project-ref'];
  if (!refPattern.test(ref ?? '')) fail('PROJECT_REF');
  const forbidden = [...options.forbid, ...(env.TRIP_RECORD_FORBIDDEN_SUPABASE_REFS ?? '').split(/[\s,]+/).filter(Boolean)];
  if (!forbidden.length || forbidden.some(value => !refPattern.test(value))) fail('FORBIDDEN_REFS');
  let url;
  try { url = new URL(env.STAGING_DATABASE_URL); } catch { fail('STAGING_DATABASE_URL'); }
  let user;
  try { user = decodeURIComponent(url.username).toLowerCase(); } catch { fail('STAGING_DATABASE_URL'); }
  const host = url.hostname.toLowerCase();
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.search || url.hash
      || url.pathname !== '/postgres' || !url.password) fail('STAGING_DATABASE_URL');
  if (forbidden.some(value => ref === value || host.includes(value) || user.includes(value))) fail('FORBIDDEN_REFS');
  const direct = host === `db.${ref}.supabase.co` && ['postgres', `postgres.${ref}`].includes(user);
  const pooler = /^[a-z0-9.-]+\.pooler\.supabase\.com$/.test(host) && user === `postgres.${ref}`;
  if (!direct && !pooler) fail('PROJECT_REF_MATCH');
  return { ref };
}
export async function loadLayer(name) {
  if (!layers.includes(name)) fail('LAYER');
  const manifest = JSON.parse(await readFile(resolve(root, `supabase/staging/${name}.json`), 'utf8'));
  for (const entry of [...manifest.files, ...manifest.rollback, ...(manifest.optional ?? []).flatMap(step => [...step.files, ...step.rollback])]) {
    const path = resolve(root, entry.path);
    if (!relative(root, path).startsWith(`supabase${sep}`) || relative(root, path).includes('..')) fail('MANIFEST_PATH');
    const sql = await readFile(path, 'utf8');
    if (createHash('sha256').update(sql).digest('hex') !== entry.sha256) fail('MANIFEST_SHA256');
  }
  return manifest;
}
export async function plan(options) {
  const manifest = await loadLayer(options.layer ?? 'hotfix_baseline');
  let files = manifest.files;
  if (options.from) {
    const from = await loadLayer(options.from);
    if (from.files.length >= files.length || !from.files.every((entry, i) => entry.sha256 === files[i].sha256 && entry.path === files[i].path)) fail('LAYER_ORDER');
    files = files.slice(from.files.length);
  }
  if (manifest.blocked.length && !options['dry-run'] && !options['allow-partial']) fail('PHASE3_MISSING');
  return files;
}
export function execute(sql, env, run = spawnSync) {
  // Connection never appears in argv or logs. psql startup files and prompts disabled.
  const result = run('psql', ['-X', '--no-password', '--quiet', '--set', 'ON_ERROR_STOP=1', '--file', '-'], {
    env: { PATH: env.PATH ?? process.env.PATH, PGDATABASE: env.STAGING_DATABASE_URL, PGAPPNAME: 'trip-record-staging', PGCONNECT_TIMEOUT: '10', PGSSLMODE: 'require', PGOPTIONS: '-c statement_timeout=60000 -c lock_timeout=10000' },
    input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 120000,
  });
  if (result.error || result.status !== 0) fail('PSQL');
  return result.stdout ?? '';
}
export async function confirmReset(ref) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) fail('INTERACTIVE_CONFIRMATION');
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    // Do not echo the ref in the prompt; the operator types their private ref.
    if ((await prompt.question('STAGING_RESET：請輸入 staging project ref：')) !== ref) fail('RESET_CONFIRMATION');
  } finally { prompt.close(); }
}
export async function fileSql(entry) {
  const sql = await readFile(resolve(root, entry.path), 'utf8');
  return entry.transaction ? `begin;\n${sql}\ncommit;` : sql;
}
