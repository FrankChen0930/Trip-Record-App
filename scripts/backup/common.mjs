import { parseArgs } from 'node:util';
import { readFile, realpath, lstat, mkdir, chmod, access, statfs, open, rename } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve, dirname, basename, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

export const ERROR_CODES = Object.freeze({ ARCHIVE_DIR_MISSING:20, MANIFEST_MISSING:21, PERMISSION_DENIED:22, PERMISSION_TOO_OPEN:23, CHECKSUM_MISMATCH:24, DECRYPTION_FAILED:25, INSUFFICIENT_DISK_SPACE:26, TTY_REQUIRED:27, CONFIG_INVALID:28, UNEXPECTED_ERROR:70 });
export class BackupError extends Error {
  constructor(message, category='CONFIG_INVALID', code=category) {
    super(message); this.name='BackupError'; this.category=category; this.exitCode=ERROR_CODES[category]; this.safeCode=code;
  }
}
export function refuse(message, category, code) {
  category ??= /capacity|budget exceeded|byte budget|reserve/i.test(message)?'INSUFFICIENT_DISK_SPACE':/checksum|sha-?256 mismatch|receipt mismatch/i.test(message)?'CHECKSUM_MISMATCH':/decrypt/i.test(message)?'DECRYPTION_FAILED':/access denied/i.test(message)?'PERMISSION_DENIED':'CONFIG_INVALID';
  throw new BackupError(message,category,code);
}
const SAFE_HINTS = Object.freeze({
  INVALID_REPORT_NAME:'Use reconcile-photos.json or reconcile-covers.json (maximum 64 characters).',
  REPORT_EXISTS:'Choose a new report name; existing reports are never overwritten.',
  TARGET_PERMISSION:'Check ownership, access and symlinks; directories need 700 and files need 600.',
  TARGET_NOT_PRIVATE:'Check private directories have mode 700 and files have mode 600.',
  MANIFEST_MISSING:'Provide an existing private inventory or checksum manifest.',
  DUMP_MISSING:'Provide the existing private encrypted dump set.',
  DECRYPT_FAILED:'Check the passphrase and encrypted input integrity.',
  INSUFFICIENT_SPACE:'Check both filesystem reserves and the byte budget.',
  INVALID_ARGUMENT:'Check required options and documented flag values.',
  TTY_REQUIRED:'Run from an interactive terminal.',
});
function safeError(error,category) {
  const mapped={PERMISSION_DENIED:'TARGET_PERMISSION',PERMISSION_TOO_OPEN:'TARGET_NOT_PRIVATE',
    DECRYPTION_FAILED:'DECRYPT_FAILED',INSUFFICIENT_DISK_SPACE:'INSUFFICIENT_SPACE'};
  const candidate=error instanceof BackupError?error.safeCode:category;
  const code=Object.hasOwn(SAFE_HINTS,candidate)?candidate:mapped[candidate]??
    (Object.hasOwn(ERROR_CODES,candidate)?candidate:'UNEXPECTED_ERROR');
  return {code,hint:SAFE_HINTS[code]??'Check local inputs and configuration; private details are suppressed.'};
}
export function errorResult(error) {
  if (error instanceof BackupError) return {...safeError(error,error.category),exitCode:error.exitCode,message:`${error.category}: ${error.message}`};
  const category=['EACCES','EPERM','EROFS'].includes(error?.code)?'PERMISSION_DENIED':error?.code==='ENOSPC'?'INSUFFICIENT_DISK_SPACE':error?.code==='ENOENT'||error instanceof SyntaxError||error instanceof TypeError&&error.code?.startsWith('ERR_PARSE_ARGS')?'CONFIG_INVALID':'UNEXPECTED_ERROR';
  // Only the class identifier survives; never emit messages, filenames or SDK metadata.
  const className=Object.getPrototypeOf(error??{})?.constructor?.name;
  const name=/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(className??'')?className:'Error';
  return {...safeError(error,category),exitCode:ERROR_CODES[category],message:`${category}: ${category==='UNEXPECTED_ERROR'?`Unexpected ${name}; details suppressed`:'Check local configuration, access and available space'}`};
}
export function reportError(error) { const result=errorResult(error); console.error(result.message); process.exitCode=result.exitCode; }
export function requireTool(tool) {
  const result=spawnSync(tool,['--version'],{stdio:'ignore',env:cleanToolEnv()});
  if (result.error || result.status!==0) refuse('Required local tool unavailable','CONFIG_INVALID');
}
export async function assertPrivate(path,{directory=false,missing='CONFIG_INVALID'}={}) {
  let s;
  try { s=await lstat(path); } catch(e) { if(e.code==='ENOENT') refuse('Required local input is missing',missing); throw e; }
  if(s.isSymbolicLink() || (directory?!s.isDirectory():!s.isFile()) || s.uid!==process.getuid()) refuse('Input must be regular and owned by current user','PERMISSION_DENIED');
  const mode=directory?0o700:0o600;
  // The placeholder is intentional: never disclose private nested path names.
  if((s.mode&0o077)) refuse(`Required mode ${mode.toString(8)}; fix: chmod ${mode.toString(8)} -- '<${directory?'directory':'file'}>'`,'PERMISSION_TOO_OPEN');
  if((s.mode&0o7777)!==mode) refuse(`Required owner access mode ${mode.toString(8)}`,'PERMISSION_DENIED');
  await access(path,constants.R_OK|(directory?constants.X_OK:0));
  return s;
}
export const GiB = 1024 ** 3;
export const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
export function cli(extra = {}, args = process.argv.slice(2)) {
  const { values } = parseArgs({ args, options: {
    config: { type:'string' }, 'env-file': { type:'string' }, 'dry-run': { type:'boolean', default:false },
    target: { type:'string', default:undefined },
    'max-bytes': { type:'string' }, 'min-free-gb': { type:'string', default:'50' },
    ...extra,
  }, strict:true, allowPositionals:false });
  return values;
}
export function r2Bucket(value) {
  if(typeof value!=='string' || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(value)) refuse('R2_BUCKET_NAME invalid');
  return value;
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
  if (missing.length) refuse('Missing required configuration variables');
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
  await assertPrivate(actual);
  if (s.size > 65536) refuse('Backup env file must be a small regular file with mode 600');
  return parseDedicatedEnv(await readFile(actual, 'utf8'));
}
export function checkCapacity({ freeBytes, hostFreeGb, plannedBytes, maxBytes, minFreeGb }) {
  for (const n of [freeBytes, hostFreeGb, plannedBytes, maxBytes, minFreeGb]) if (!Number.isFinite(n) || n < 0) refuse('Capacity input invalid','CONFIG_INVALID');
  if (plannedBytes > maxBytes) refuse('Capacity refused: --max-bytes exceeded');
  if (freeBytes - plannedBytes < minFreeGb * GiB) refuse('Capacity refused: backup filesystem below reserve');
  if (hostFreeGb * GiB - plannedBytes < minFreeGb * GiB) refuse('Capacity refused: Windows VHDX host drive below reserve');
  return true;
}
export function cleanToolEnv() {
  return Object.fromEntries(['PATH','HOME','SystemRoot','WSL_DISTRO_NAME'].filter(k => process.env[k]).map(k => [k,process.env[k]]));
}
export async function privateDir(path) {
  // Create parents one at a time; never chmod an existing user directory.
  try { await lstat(path); }
  catch(e) {
    if(e.code!=='ENOENT') throw e;
    const parent=dirname(resolve(path));
    try { await lstat(parent); } catch(e) { if(e.code!=='ENOENT') throw e; await privateDir(parent); }
    try { await mkdir(path,{mode:0o700}); await chmod(path,0o700); }
    catch(e) { if(e.code!=='EEXIST') throw e; }
  }
  await assertPrivate(path,{directory:true});
}
export async function writeJson(path, value) {
  await privateDir(dirname(path));
  const handle = await open(path,'wx',0o600);
  try { await handle.writeFile(JSON.stringify(value,null,2)+'\n'); } finally { await handle.close(); }
}
export async function readJson(path) { await assertPrivate(path,{missing:'MANIFEST_MISSING'}); return JSON.parse(await readFile(path,'utf8')); }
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
    main().catch(reportError);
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
  if (mount.error || mount.status !== 0) refuse('Capacity refused: Windows host drive must be mounted');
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
  if (mount.error || mount.status !== 0) refuse('Capacity refused: Windows host drive must be mounted');
  const [host,local]=await Promise.all([statfs('/mnt/d'),statfs(args.target)]);
  const free=Math.min(Number(host.bavail)*Number(host.bsize),Number(local.bavail)*Number(local.bsize));
  if (!Number.isSafeInteger(remainingBytes) || remainingBytes<0) refuse('Invalid remaining byte count','CONFIG_INVALID');
  if (free < 50*GiB+remainingBytes) refuse('Capacity refused: below 50 GiB reserve plus remaining bytes');
}
