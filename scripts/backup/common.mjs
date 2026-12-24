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
    config: { type:'string' }, 'env-file': { type:'string' }, 'dry-run': { type:'boolean', default:false },
    target: { type:'string', default:undefined },
    'max-bytes': { type:'string' }, 'min-free-gb': { type:'string', default:'50' },
    ...extra,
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
  const permitted = new Set(['SUPABASE_DB_URL','BACKUP_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','DB_HOST','DB_USER','DB_PORT','DB_NAME','DB_CA_PATH','R2_PUBLIC_URL','BACKUP_ROOT']);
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
  if (!path) refuse('--config is required (dedicated backup.env outside repository)');
  const actual = await realpath(path);
  const rel = relative(repoRoot, actual);
  if (!rel.startsWith('..'+ '/') && rel !== '..' && !isAbsolute(rel)) refuse('Backup env file must be outside repository');
  if (basename(actual) !== 'backup.env') refuse('Dedicated credential file must be named backup.env');
  const s = await lstat(actual);
  if (s.uid !== process.getuid() || !s.isFile() || s.size > 65536 || (s.mode & 0o077)) refuse('Backup env file must be a small regular file with mode 600');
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
export async function privateDir(path) {
  await mkdir(path,{ recursive:true, mode:0o700 });
  const s=await lstat(path);
  if (!s.isDirectory() || s.isSymbolicLink() || (s.mode & 0o077) || s.uid !== process.getuid()) refuse('Private directory must be owned by current user with mode 700');
}
export async function writeJson(path, value) {
  await privateDir(dirname(path));
  const handle = await open(path,'wx',0o600);
  try { await handle.writeFile(JSON.stringify(value,null,2)+'\n'); } finally { await handle.close(); }
}
export async function readJson(path) { return JSON.parse(await readFile(path,'utf8')); }
export function safeKey(key) {
  if (typeof key !== 'string' || !key || key.includes('\\') || key.startsWith('/') || /[\x00-\x1f\x7f]/.test(key) || key.split('/').some(s => !s || s === '.' || s === '..')) refuse('Unsafe object/file key');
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

export async function configure(args, {dataTarget=false}={}) {
  if (dataTarget && !args.target) refuse('Explicit private media --target required');
  const env=await credentials(args.config);
  required(env,['BACKUP_ROOT']);
  if (!isAbsolute(env.BACKUP_ROOT)) refuse('BACKUP_ROOT must be absolute');
  await privateDir(env.BACKUP_ROOT);
  const root=await realpath(env.BACKUP_ROOT);
  const rel=relative(repoRoot,root);
  if (rel === '' || (!rel.startsWith('../') && rel !== '..' && !isAbsolute(rel))) refuse('Backup root must be outside repository');
  args.target=resolve(args.target || root);
  if (dataTarget && (args.target===root || ['database','drills','git'].includes(relative(root,args.target).split('/')[0]))) refuse('Media target must be separate from existing database/drill/git backups');
  if (args.target !== root && !args.target.startsWith(root+'/')) refuse('Target must be under BACKUP_ROOT');
  if (args.target!==root) await safeDestination(root,relative(root,args.target));
  await privateDir(args.target);
  return env;
}
export async function guardedBudget(args, plannedBytes, consumedBytes=0) {
  const max=numberOption(args['max-bytes'],'--max-bytes',{integer:true,min:1});
  if (consumedBytes+plannedBytes > max) refuse('Capacity refused: per-run byte budget exceeded');
  const mount=spawnSync('mountpoint',['-q','/mnt/d'],{stdio:'ignore',env:cleanToolEnv()});
  if (mount.status !== 0) refuse('Capacity refused: /mnt/d must be mounted');
  const [host,local]=await Promise.all([statfs('/mnt/d'),statfs(args.target)]);
  checkCapacity({freeBytes:Number(local.bavail)*Number(local.bsize),hostFreeGb:Number(host.bavail)*Number(host.bsize)/GiB,plannedBytes,maxBytes:max-consumedBytes,minFreeGb:50});
}
export function planCapacity(bytes,count=0,chunkBytes=2*GiB) {
  for (const n of [bytes,count,chunkBytes]) if (!Number.isSafeInteger(n) || n<0) refuse('Invalid plan');
  // Include receipts, USTAR headers/padding, per-chunk framing and GPG overhead.
  const tar=bytes+count*16384+10240;
  const encrypted=tar+Math.ceil(tar/65536)*64+1048576;
  const staging=Math.min(tar,chunkBytes)+1048576;
  const total=bytes+encrypted+staging;
  if (!Number.isSafeInteger(total)) refuse('Plan exceeds safe integer range');
  return {download_bytes:bytes,encrypted_bytes:encrypted,staging_bytes:staging,total_bytes:total,reserve_bytes:50*GiB};
}

// Disk-only guard: byte budgets are charged separately by the transfer worker.
export async function guardedReserve(args, remainingBytes) {
  const mount=spawnSync('mountpoint',['-q','/mnt/d'],{stdio:'ignore',env:cleanToolEnv()});
  if (mount.status !== 0) refuse('Capacity refused: /mnt/d must be mounted');
  const [host,local]=await Promise.all([statfs('/mnt/d'),statfs(args.target)]);
  const free=Math.min(Number(host.bavail)*Number(host.bsize),Number(local.bavail)*Number(local.bsize));
  if (!Number.isSafeInteger(remainingBytes) || remainingBytes<0 || free < 50*GiB+remainingBytes) refuse('Capacity refused: below 50 GiB reserve plus remaining bytes');
}
