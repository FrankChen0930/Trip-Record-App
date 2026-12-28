import { spawn } from 'node:child_process';
import { open, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { inventoryQueries } from './upgrade.mjs';
export function pgEnvironment(targetUrl) {
  const u = new URL(targetUrl);
  if (!['postgres:','postgresql:'].includes(u.protocol) || !u.hostname || !u.username || u.pathname.length < 2 || [...u.searchParams.keys()].some(k => !['sslmode'].includes(k))) throw new Error('INVALID_TARGET_URL');
  return { PATH: process.env.PATH, HOME: process.env.HOME, PGHOST: u.hostname, PGPORT: u.port || '5432',
    PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
    PGSSLMODE: u.searchParams.get('sslmode') || 'prefer', PGCONNECT_TIMEOUT: '8' };
}
export async function dump(command, args, output, env, clientContainer) {
  if (clientContainer) {
    if (!/^trip-record-pgtest-\d+-[1-3]$/.test(clientContainer) || env.PGHOST !== '127.0.0.1' || !/^5566[1-3]$/.test(env.PGPORT) || process.env.DB_TEST_DISPOSABLE !== '1') throw new Error('DISPOSABLE_CLIENT_REQUIRED');
    args = ['exec',...['PGUSER','PGPASSWORD','PGDATABASE','PGSSLMODE'].flatMap(k=>['-e',k]),clientContainer,command,'--host=127.0.0.1','--port=5432',...args];
    command='docker';
  }
  const fd = await open(output,'wx',0o600);
  try {
    await new Promise((accept,reject) => {
      const child = spawn(command,args,{ env, stdio: ['ignore',fd.fd,'ignore'] });
      child.once('error',()=>reject(new Error('BACKUP_CLIENT_UNAVAILABLE')));
      child.once('close',code=>code===0 ? accept() : reject(new Error('BACKUP_CLIENT_FAILED')));
    });
  } catch (error) { await unlink(output); throw error; }
  finally { await fd.close(); }
}
export async function backup(db,targetUrl,output,{clientContainer}={}) {
  const env = pgEnvironment(targetUrl);
  const schemas = (await db.query("select nspname from pg_namespace where nspname in ('public','auth','storage') or (left(nspname,4)='app_' or left(nspname,3)='ai_') or oid in (select extnamespace from pg_extension where extname<>'plpgsql') order by 1")).rows.map(r=>r.nspname);
  // Save ACL/catalog and role memberships privately; pg_dump retains ownership and grants.
  const notes = {};
  for (const [name,sql] of Object.entries(inventoryQueries)) notes[name]=(await db.query(sql)).rows;
  notes.memberships=(await db.query('select pg_get_userbyid(roleid) role,pg_get_userbyid(member) member,admin_option from pg_auth_members order by 1,2')).rows;
  notes.defaultAcl=(await db.query('select pg_get_userbyid(defaclrole) role,defaclnamespace::regnamespace::text schema,defaclobjtype,defaclacl::text from pg_default_acl')).rows;
  const noteFile=await open(`${output}.catalog.json`,'wx',0o600);
  try { await noteFile.writeFile(JSON.stringify(notes,null,2)+'\n'); } finally { await noteFile.close(); }
  await dump('pg_dumpall',['--roles-only','--no-role-passwords','--no-password'],`${output}.roles.sql`,env,clientContainer);
  await dump('pg_dump',['--format=custom','--no-password',...schemas.flatMap(s=>['--schema',s])],output,env,clientContainer);
}
export async function main(args=process.argv.slice(2)) {
  const opts={};
  for(let i=0;i<args.length;i+=2) {
    if(!['--target-url','--output','--confirm'].includes(args[i])||!args[i+1]) throw new Error('INVALID_ARGUMENTS');
    opts[args[i].slice(2)]=args[i+1];
  }
  if(!opts['target-url']||!opts.output||opts.confirm!=='TRAVEL RECORD BACKUP') throw new Error('EXPLICIT_BACKUP_INPUT_REQUIRED');
  pgEnvironment(opts['target-url']);
  const db=new Client({connectionString:opts['target-url'],connectionTimeoutMillis:8000}); db.on('error',()=>{});
  try { await db.connect(); await backup(db,opts['target-url'],resolve(opts.output)); console.log('BACKUP_COMPLETE'); }
  finally { await db.end(); }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) main().catch(()=>{ console.error('BACKUP_FAILED (private output may be incomplete; keep service closed)');process.exitCode=1; });
