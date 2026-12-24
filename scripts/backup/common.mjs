import { parseArgs } from 'node:util';
import { readFile, realpath, lstat, mkdir, statfs, open, rename } from 'node:fs/promises';
import { resolve, dirname, basename, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

export class BackupError extends Error {}
export function refuse(message) { throw new BackupError(message); }
export const GiB = 1024 ** 3;
export const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
export function cli(extra = {}) {
  const { values } = parseArgs({ options: {
    'env-file': { type:'string' }, 'dry-run': { type:'boolean', default:false },
    target: { type:'string', default:'/home/frank/trip-record-backups' },
    'max-bytes': { type:'string' }, 'min-free-gb': { type:'string', default:'50' },
    'host-drive-free-gb': { type:'string' }, ...extra,
  }, strict:true, allowPositionals:false });
  return values;
}
export function numberOption(value, name, { integer = false, min = 0 } = {}) {
  const n = Number(value);
  if (value === undefined || value === '' || !Number.isFinite(n) || n < min || (integer && !Number.isSafeInteger(n))) refuse(`${name}: invalid or missing`);
  return n;
}
export function limits(args) {
  return { maxBytes: numberOption(args['max-bytes'], '--max-bytes', { integer:true, min:1 }), minFreeGb: numberOption(args['min-free-gb'], '--min-free-gb') };
}
export function required(env, names) {
  const missing = names.filter(name => !env[name]?.trim());
  if (missing.length) refuse(`Missing variables: ${missing.join(', ')}`);
}
export function parseDedicatedEnv(text) {
  const env = {};
  const permitted = new Set(['R2_ACCOUNT_ID','R2_ACCESS_KEY_ID','R2_SECRET_ACCESS_KEY','R2_BUCKET','SUPABASE_DB_URL','BACKUP_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY']);
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!m || !permitted.has(m[1]) || Object.hasOwn(env,m[1])) refuse('Backup env file: invalid, duplicate or unsupported variable name');
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1,-1);
    // No shell evaluation, variable expansion or dotenv side effects.
    env[m[1]] = value;
  }
  return env;
}
export async function credentials(path) {
  if (!path) refuse('--env-file is required (dedicated backup.env outside repository)');
  const actual = await realpath(path);
  const rel = relative(repoRoot, actual);
  if (!rel.startsWith('..'+ '/') && rel !== '..' && !isAbsolute(rel)) refuse('Backup env file must be outside repository');
  if (basename(actual) !== 'backup.env') refuse('Dedicated credential file must be named backup.env');
  const s = await lstat(actual);
  if (!s.isFile() || s.size > 65536 || (s.mode & 0o077)) refuse('Backup env file must be a small regular file with mode 600');
  return parseDedicatedEnv(await readFile(actual, 'utf8'));
}
export function checkCapacity({ freeBytes, hostFreeGb, plannedBytes, maxBytes, minFreeGb }) {
  for (const n of [freeBytes, hostFreeGb, plannedBytes, maxBytes, minFreeGb]) if (!Number.isFinite(n) || n < 0) refuse('Capacity input invalid');
  if (plannedBytes > maxBytes) refuse('Capacity refused: --max-bytes exceeded');
  if (freeBytes - plannedBytes < minFreeGb * GiB) refuse('Capacity refused: backup filesystem below reserve');
  if (hostFreeGb * GiB - plannedBytes < minFreeGb * GiB) refuse('Capacity refused: Windows VHDX host drive below reserve');
  return true;
}
export function cleanToolEnv() {
  return Object.fromEntries(['PATH','HOME','SystemRoot','WSL_DISTRO_NAME'].filter(k => process.env[k]).map(k => [k,process.env[k]]));
}
export function detectHostDrive() {
  // Match this WSL distribution's Lxss registry entry; never guess another VHDX drive.
  const script = String.raw`$d=$env:WSL_DISTRO_NAME; $x=Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Lxss' | Get-ItemProperty | Where-Object {$_.DistributionName -eq $d}; if (@($x).Count -ne 1) {exit 2}; $p=$x.BasePath.Replace('\\?\',''); $drive=[System.IO.Path]::GetPathRoot($p); $f=Get-PSDrive -Name $drive.Substring(0,1); @{drive=$drive;free_bytes=$f.Free} | ConvertTo-Json -Compress`;
  const result = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script], { env:cleanToolEnv(), encoding:'utf8', windowsHide:true, timeout:10000 });
  if (result.error || result.status !== 0) return null;
  try {
    const data = JSON.parse(result.stdout.trim());
    if (!/^[A-Z]:\\$/i.test(data.drive) || !Number.isFinite(data.free_bytes) || data.free_bytes < 0) return null;
    return { hostFreeGb:data.free_bytes/GiB, drive:data.drive, source:'Lxss registry + Get-PSDrive' };
  } catch { return null; }
}
export function hostCapacity(args) {
  const detected = detectHostDrive();
  if (detected) return detected;
  return { hostFreeGb:numberOption(args['host-drive-free-gb'],'--host-drive-free-gb'), drive:'explicit override (verify D:)', source:'manual fallback' };
}
export async function privateDir(path) { await mkdir(path,{ recursive:true, mode:0o700 }); }
export async function diskBudget(args, plannedBytes, consumedBytes = 0) {
  const targetStat = await lstat(args.target);
  if (!targetStat.isDirectory() || targetStat.isSymbolicLink() || (targetStat.mode & 0o077)) refuse('Backup target must be a private directory (mode 700)');
  const { maxBytes, minFreeGb } = limits(args);
  const s = await statfs(args.target);
  const host = hostCapacity(args);
  // With manual fallback, subtract bytes written since start. With detection, use current free bytes.
  const hostFreeGb = host.hostFreeGb - (host.source === 'manual fallback' ? consumedBytes/GiB : 0);
  checkCapacity({freeBytes:Number(s.bavail)*Number(s.bsize), hostFreeGb, plannedBytes, maxBytes:maxBytes-consumedBytes, minFreeGb});
  return { freeBytes:Number(s.bavail)*Number(s.bsize), ...host, plannedBytes, maxBytes, minFreeGb };
}
export async function writeJson(path, value) {
  await privateDir(dirname(path));
  const handle = await open(path,'wx',0o600);
  try { await handle.writeFile(JSON.stringify(value,null,2)+'\n'); } finally { await handle.close(); }
}
export async function readJson(path) { return JSON.parse(await readFile(path,'utf8')); }
export function safeKey(key) {
  if (typeof key !== 'string' || !key || key.includes('\\') || key.startsWith('/') || key.includes('\0') || key.split('/').some(s => !s || s === '.' || s === '..')) refuse('Unsafe object/file key');
  return key;
}
export async function safeDestination(root, key) {
  safeKey(key);
  await privateDir(root);
  const base = await realpath(root);
  const dest = resolve(base,key);
  const parts = relative(base,dest).split('/');
  let current = base;
  for (const part of parts) {
    current = resolve(current,part);
    try { if ((await lstat(current)).isSymbolicLink()) refuse('Symlink in backup path refused'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  await privateDir(dirname(dest));
  return dest;
}
export async function atomicReplace(temp,dest) { await rename(temp,dest); }
export function entry(meta, main) {
  if (process.argv[1] && meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch(error => { console.error(error instanceof BackupError ? error.message : 'Backup operation failed (details suppressed to protect credentials)'); process.exitCode = 1; });
  }
}
export function dryRun(args, description) {
  if (!args['dry-run']) return false;
  console.log(`DRY RUN / OFFLINE: ${description}. No credentials loaded, no network or subprocesses, no files written.`);
  return true;
}
export function pgConnection(value) {
  let url;
  try { url = new URL(value); } catch { refuse('SUPABASE_DB_URL: invalid'); }
  const host = url.hostname.replace(/^\[|\]$/g,'');
  if (!['postgres:','postgresql:'].includes(url.protocol) || !host || !url.username || !/^\/[a-zA-Z0-9_-]+$/.test(url.pathname) || url.hash) refuse('SUPABASE_DB_URL: invalid database target');
  for (const key of url.searchParams.keys()) if (key !== 'sslmode') refuse('SUPABASE_DB_URL: connection overrides refused');
  const local = ['127.0.0.1','localhost','::1'].includes(host);
  const mode = url.searchParams.get('sslmode') || (local ? 'disable' : 'verify-full');
  if (!['disable','require','verify-ca','verify-full'].includes(mode) || (!local && mode === 'disable')) refuse('SUPABASE_DB_URL: invalid sslmode');
  return { url, local, host, env:{...cleanToolEnv(), PGHOST:host, PGPORT:url.port || '5432', PGDATABASE:url.pathname.slice(1), PGUSER:decodeURIComponent(url.username), PGPASSWORD:decodeURIComponent(url.password), PGSSLMODE:mode, PGPASSFILE:'/dev/null', PGCONNECT_TIMEOUT:'10', PGAPPNAME:'trip-record-backup'} };
}
export function assertExpectedHost(host, expected) { if (!expected || host !== expected.toLowerCase()) refuse('--expect-host must match the explicit database host'); }
