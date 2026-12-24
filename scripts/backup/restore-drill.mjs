import { open, mkdtemp, chmod, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { cli, dryRun, entry, refuse, credentials, required, limits, safeDestination, privateDir, diskBudget, readJson, writeJson, pgConnection } from './common.mjs';
import { defaultPassphrase } from './encrypt.mjs';
import { decryptFile } from './decrypt.mjs';
import { verifyManifest, compareRowCounts } from './verify.mjs';
import { guardTestDatabase } from '../guard/test-database.mjs';
import { rowCounts } from './db-dump.mjs';

/** Extract only our USTAR regular files/directories; reject links, traversal and extensions. */
export async function extractSafeTar(archive,root,maxBytes) {
  const handle=await open(archive,'r');
  let offset=0,total=0;
  const names=new Set();
  try {
    const archiveSize=(await handle.stat()).size;
    while (offset+512 <= archiveSize) {
      const header=Buffer.alloc(512); await handle.read(header,0,512,offset); offset+=512;
      if (header.every(b=>b===0)) return {bytes:total,files:names.size};
      const string=(start,len)=>header.subarray(start,start+len).toString('utf8').replace(/\0.*$/s,'');
      const octal=(start,len)=>{const text=string(start,len).trim(); if (!/^[0-7]+$/.test(text)) refuse('Unsupported tar numeric field'); return parseInt(text,8);};
      const saved=octal(148,8); let sum=0; for(let i=0;i<512;i++) sum+=(i>=148 && i<156)?32:header[i];
      if (saved !== sum || !string(257,6).startsWith('ustar')) refuse('Invalid USTAR header');
      const size=octal(124,12); const type=String.fromCharCode(header[156] || 48);
      if (!['0','5'].includes(type)) refuse('Tar links, special files and extensions refused');
      let name=[string(345,155),string(0,100)].filter(Boolean).join('/').replace(/^\.\//,'').replace(/\/$/,'');
      if (name === '.' || name === '') { if (type !== '5' || size !== 0) refuse('Invalid tar root'); continue; }
      if (names.has(name)) refuse('Duplicate tar entry'); names.add(name);
      total+=size;
      if (!Number.isSafeInteger(total) || total > maxBytes || offset+size > archiveSize) refuse('Tar size exceeds extraction limit');
      const dest=await safeDestination(root,name);
      if (type === '5') { if (size !== 0) refuse('Invalid tar directory'); await privateDir(dest); }
      else {
        const output=await open(dest,'wx',0o600);
        try {
          let remaining=size, position=offset;
          while (remaining) {
            const chunk=Buffer.alloc(Math.min(65536,remaining));
            const {bytesRead}=await handle.read(chunk,0,chunk.length,position);
            if (!bytesRead) refuse('Truncated tar file');
            await output.writeFile(chunk.subarray(0,bytesRead));
            position+=bytesRead; remaining-=bytesRead;
          }
        } finally { await output.close(); }
      }
      offset+=Math.ceil(size/512)*512;
    }
    refuse('Tar end marker missing');
  } finally { await handle.close(); }
}
export function restoreTarget(env,appEnv) {
  required(env,['SUPABASE_DB_URL','BACKUP_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY']);
  guardTestDatabase({APP_ENV:appEnv,NEXT_PUBLIC_SUPABASE_URL:env.BACKUP_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_ANON_KEY:env.SUPABASE_SERVICE_ROLE_KEY,SUPABASE_DB_URL:env.SUPABASE_DB_URL}, {localOnly:true});
  return pgConnection(env.SUPABASE_DB_URL);
}
export async function main() {
  const args=cli({input:{type:'string'},'passphrase-file':{type:'string'},'scratch-parent':{type:'string',default:tmpdir()},'restore-db':{type:'boolean',default:false},'restore-auth-users':{type:'boolean',default:false},'app-env':{type:'string'}});
  if (dryRun(args,'decrypt -> private scratch -> bounded USTAR extraction -> SHA-256 verify -> optional empty LOCAL PostgreSQL restore; never production')) return;
  if (!args.input) refuse('--input encrypted backup required');
  const max=limits(args).maxBytes;
  await privateDir(args['scratch-parent']);
  const scratch=await mkdtemp(join(args['scratch-parent'],'trip-restore-')); await chmod(scratch,0o700);
  // Reserve both archive plaintext and extracted files, plus caller's default 50GiB reserve.
  await diskBudget({...args,target:scratch,'max-bytes':String(max*2)},max*2);
  const archive=join(scratch,'decrypted.tar'); const content=join(scratch,'content'); await privateDir(content);
  await decryptFile(args.input,archive,args['passphrase-file'] ?? defaultPassphrase(),{...args,target:scratch});
  await extractSafeTar(archive,content,max);
  await verifyManifest(content,await readJson(join(content,'sha256-manifest.json')));
  const report={integrity:'verified',restore:'BLOCKED',reason:'Local database restore not requested or PostgreSQL unavailable',scratch};
  if (args['restore-db']) {
    const env=await credentials(args['env-file']); const connection=restoreTarget(env,args['app-env']);
    const probe=spawnSync('psql',['-X','--no-password','-A','-t','-c',"select count(*) from pg_tables where schemaname='public'"],{env:connection.env,encoding:'utf8',timeout:10000});
    if (!probe.error && probe.status === 0) {
      if (probe.stdout.trim() !== '0') refuse('Restore requires an EMPTY local public schema; never resets existing data');
      for (const name of ['baseline-sanitized.sql','public-data.sql']) if (!(await lstat(join(content,name))).isFile()) refuse('Restore dump missing');
      const restoreFiles=[join(content,'baseline-sanitized.sql')];
      if (args['restore-auth-users']) {
        const authPath=join(content,'auth-users-SENSITIVE.sql');
        if (!(await lstat(authPath)).isFile()) refuse('Sensitive auth.users dump missing');
        const authProbe=spawnSync('psql',['-X','--no-password','-A','-t','-c','select count(*) from auth.users'],{env:connection.env,encoding:'utf8',timeout:10000});
        if (authProbe.error || authProbe.status !== 0 || authProbe.stdout.trim() !== '0') refuse('Sensitive auth restore requires an EMPTY local auth.users table');
        restoreFiles.push(authPath);
      }
      restoreFiles.push(join(content,'public-data.sql'));
      const result=spawnSync('psql',['-X','--no-password','--single-transaction','--set=ON_ERROR_STOP=1',...restoreFiles.flatMap(path=>['--file',path])],{env:connection.env,stdio:'ignore'});
      if (result.error || result.status !== 0) refuse('Local restore failed (diagnostics suppressed)');
      const actual=rowCounts(connection); const expected=await readJson(join(content,'row-counts.json'));
      if (!expected.tables || !actual.tables) refuse('Restore row-count verification unavailable');
      report.tables=compareRowCounts(expected.tables,actual.tables);
      report.auth_users_restored=args['restore-auth-users'];
      report.restore='verified'; report.reason='Sanitized public schema + public data restored locally and row counts matched; auth/storage/service recovery not verified';
    }
  }
  await writeJson(join(scratch,'restore-report.json'),report); console.log(JSON.stringify(report,null,2));
  if (report.restore === 'BLOCKED') process.exitCode=2;
}
entry(import.meta,main);
