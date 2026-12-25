import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { validateDeployEnv } from '../../lib/env/deploy.mjs';

// Mirrors lib/env/index.ts; this CLI never imports app code or loads process.env.
export const requiredNames = Object.freeze([
  'APP_ENV', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET',
  'GOOGLE_PLACES_API_KEY', 'ALLOWED_ORIGINS',
]);

// Deliberately small dotenv subset: one assignment per line; no interpolation,
// command execution, multiline values, or duplicate assignments.
export function parseAssignments(source) {
  const values = Object.create(null);
  for (const line of source.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (/^\s*(?:#.*)?$/.test(line)) continue;
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || Object.hasOwn(values, match[1])) throw new Error('ENV_FILE');
    const [, name, raw] = match;
    let value;
    if (/^["']/.test(raw)) {
      const quoted = raw.match(/^(["'])(.*?)\1\s*(?:#.*)?$/);
      if (!quoted) throw new Error('ENV_FILE');
      value = quoted[2];
    } else {
      value = raw.replace(/#.*$/, '').trim();
    }
    if (/\$|`|\\/.test(value)) throw new Error('ENV_FILE');
    values[name] = value;
  }
  return values;
}

function privilegedKey(value) {
  if (typeof value !== 'string') return false;
  value = value.trim();
  if (/^sb_secret_/i.test(value) || /^service_role$/i.test(value)) return true;
  const parts = value.split('.');
  if (parts.length !== 3) return false;
  try {
    // Classification only, never signature/authentication verification.
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role === 'service_role';
  } catch { return false; }
}

export function checkValues(values, forbiddenRefs) {
  const checks = new Map(requiredNames.map(name => [name, Boolean(values[name]?.trim())]));
  checks.set('APP_ENV', values.APP_ENV === 'production');
  checks.set('R2_BUCKET', Boolean(values.R2_BUCKET?.trim()) && values.R2_BUCKET !== 'trip-photos');
  checks.set('VERCEL_ENV', values.VERCEL_ENV !== 'production');
  if (values.TRIP_RECORD_EXPECTED_ENV) {
    const deploy = validateDeployEnv(values);
    for (const name of deploy.invalid) checks.set(name, false);
  }
  try {
    const url = new URL(values.NEXT_PUBLIC_SUPABASE_URL);
    const match = url.hostname.match(/^([a-z0-9-]+)\.supabase\.co$/);
    checks.set('NEXT_PUBLIC_SUPABASE_URL', Boolean(match)
      && url.protocol === 'https:' && !url.port && !url.username && !url.password
      && url.pathname === '/' && !url.search && !url.hash
      && !forbiddenRefs.map(ref => ref.toLowerCase()).includes(match?.[1]));
  } catch { checks.set('NEXT_PUBLIC_SUPABASE_URL', false); }
  const privateKeys = Object.entries(values)
    .filter(([name, value]) => /SERVICE_ROLE|SECRET(?:_ACCESS)?_KEY/.test(name) && !name.startsWith('NEXT_PUBLIC_') && value)
    .map(([, value]) => value.trim());
  for (const [name, value] of Object.entries(values)) {
    if (!name.startsWith('NEXT_PUBLIC_')) continue;
    const safe = !privilegedKey(value) && !privateKeys.includes(value?.trim());
    checks.set(name, (checks.get(name) ?? true) && safe);
  }
  return [...checks].map(([name, ok]) => ({ name, ok }));
}

export async function main(args, report = line => console.log(line)) {
  const fail = name => { report(`${name} FAIL`); return 1; };
  const [file, ...flags] = args;
  if (!file || file.startsWith('-') || !flags.length || flags.length % 2) return fail('CLI_ARGUMENTS');
  const refs = [];
  for (let i = 0; i < flags.length; i += 2) {
    if (flags[i] !== '--forbid-ref' || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(flags[i + 1])) return fail('CLI_ARGUMENTS');
    refs.push(flags[i + 1]);
  }
  let values;
  try {
    // Explicit path only. Refuse symlinks, devices, directories and large files.
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > 128 * 1024) return fail('ENV_FILE');
      values = parseAssignments(await handle.readFile('utf8'));
    } finally { await handle.close(); }
  } catch { return fail('ENV_FILE'); }
  const checks = checkValues(values, refs);
  for (const { name, ok } of checks) report(`${name} ${ok ? 'PASS' : 'FAIL'}`);
  return checks.every(check => check.ok) ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
