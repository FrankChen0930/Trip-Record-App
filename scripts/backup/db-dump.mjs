import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { cli, credentials, dryRun, entry, required, pgConnection, assertExpectedHost, privateDir, diskBudget, limits, refuse, writeJson, atomicReplace, BackupError } from './common.mjs';

export async function dumpFile(command, commandArgs, path, env, maxBytes) {
  const child=spawn(command,commandArgs,{env,stdio:['ignore','pipe','ignore']});
  let bytes=0;
  const exited=new Promise((resolve,reject) => {
    child.once('error',() => reject(new BackupError('pg_dump could not start')));
    child.once('close',code => code === 0 ? resolve() : reject(new BackupError('pg_dump failed (diagnostics suppressed)')));
  });
  // Attach a handler immediately while the pipeline is running.
  exited.catch(() => {});
  const part=path+'.part';
  const limiter=new Transform({transform(chunk,encoding,callback) {
    bytes += chunk.length;
    if (bytes > maxBytes) callback(new BackupError('Database dump exceeds --max-bytes')); else callback(null,chunk);
  }});
  try {
    await pipeline(child.stdout,limiter,createWriteStream(part,{flags:'wx',mode:0o600}));
    await exited;
    await atomicReplace(part,path);
    return bytes;
  } catch (error) { child.kill('SIGTERM'); await exited.catch(() => {}); await rm(part,{force:true}); throw error; }
}
export function rowCounts(connection) {
  const base=['-X','--no-password','-A','-t','--set=ON_ERROR_STOP=1'];
  const run=sql => spawnSync('psql',[...base,'-c',sql],{env:connection.env,encoding:'utf8',maxBuffer:8*1024*1024,timeout:120000});
  const list=run("select tablename from pg_tables where schemaname='public' order by tablename");
  if (list.error || list.status !== 0) return {state:'BLOCKED',reason:'psql unavailable or row counts failed',tables:null};
  const tables={};
  for (const name of list.stdout.trim().split('\n').filter(Boolean)) {
    const result=run('select count(*) from public."'+name.replaceAll('"','""')+'"');
    if (result.error || result.status !== 0 || !/^\d+$/.test(result.stdout.trim())) refuse('Row count query failed');
    tables[name]=result.stdout.trim();
  }
  return {state:'recorded',consistency:'Sequential counts; not a shared pg_dump snapshot. Quiesce writers or use an exported snapshot for exact cross-checks.',tables};
}
export async function main() {
  const args=cli({'expect-host':{type:'string'},'include-auth-users':{type:'boolean',default:false}});
  if (dryRun(args,'pg_dump full schema + sanitized public baseline + public data; auth.users requires --include-auth-users and is sensitive')) return;
  const env=await credentials(args['env-file']); required(env,['SUPABASE_DB_URL']);
  const connection=pgConnection(env.SUPABASE_DB_URL); assertExpectedHost(connection.host,args['expect-host']);
  const version=spawnSync('pg_dump',['--version'],{env:connection.env,encoding:'utf8'});
  if (version.error || version.status !== 0 || !/^pg_dump \(PostgreSQL\) [0-9.]+/.test(version.stdout)) refuse('BLOCKED: pg_dump must be installed');
  await privateDir(args.target); const {maxBytes}=limits(args); await diskBudget(args,maxBytes);
  const jobs=[
    ['schema-full.sql',['--schema-only']],
    ['baseline-sanitized.sql',['--schema-only','--schema=public','--no-owner']],
    ['public-data.sql',['--data-only','--schema=public','--no-owner']],
  ];
  if (args['include-auth-users']) jobs.push(['auth-users-SENSITIVE.sql',['--data-only','--table=auth.users','--no-owner']]);
  let written=0;
  for (const [name,flags] of jobs) {
    const path=join(args.target,name);
    // Do not overwrite an existing backup, even if credentials/target are the same.
    if ((await import('node:fs')).existsSync(path)) refuse('Backup artifact already exists; use a fresh target');
    await diskBudget(args,maxBytes-written,written);
    written += await dumpFile('pg_dump',['--no-password',...flags],path,connection.env,maxBytes-written);
  }
  await writeJson(join(args.target,'row-counts.json'),rowCounts(connection));
  await writeJson(join(args.target,'db-metadata.json'),{state:'backup executed',target:connection.local?'local':'REMOTE',pg_dump_version:version.stdout.trim(),bytes:written,auth_users_sensitive:args['include-auth-users'],consistent_across_dumps:false});
  console.log('Database dumps executed. Schema/data dumps use separate snapshots; integrity and restore are not yet verified.');
}
entry(import.meta,main);
