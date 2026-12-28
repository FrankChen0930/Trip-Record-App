// Coordinator only: the disposable PG17 runner supplies both the DB and its client container.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import pg from 'pg';
import { realUrl } from './real-postgres.mjs';
import { productionFixture,smoke,id } from './production-fixture.mjs';
import { backup,pgEnvironment,restoreList,restoreDiagnostic,publicationRestoreSql } from '../../scripts/prod/backup.mjs';
import { snapshotDifference } from './restore-snapshot.mjs';
import { applySteps,loadSteps,preconditions,verify,inventoryQueries } from '../../scripts/prod/upgrade.mjs';
async function docker(args,env) {
 return new Promise((accept,reject)=>{
  let stdout='',stderr='';
  const child=spawn('docker',args,{env,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',chunk=>{stdout+=chunk;});
  child.stderr.on('data',chunk=>{if(stderr.length<16000)stderr+=chunk.toString().slice(0,16000-stderr.length);});
  child.once('error',()=>reject(new Error('RESTORE_CLIENT_FAILED')));
  child.once('close',code=>code===0?accept(stdout):reject(new Error(`RESTORE_FAILED (${code}): ${restoreDiagnostic(stderr,env)}`)));
 });
}
export async function snapshot(db) {
 const tables=(await db.query("select schemaname,tablename from pg_tables where schemaname in ('public','auth','storage') or (left(schemaname,4)='app_' or left(schemaname,3)='ai_') order by 1,2")).rows;
 const result={};
 for(const t of tables) {
  const name=`"${t.schemaname.replaceAll('"','""')}"."${t.tablename.replaceAll('"','""')}"`;
  result[name]=(await db.query(`select to_jsonb(t) row from ${name} t order by to_jsonb(t)::text`)).rows;
 }
 result.catalog={};
 for(const k of ['columns','constraints','policies','acl','routines','extensions','publication']) result.catalog[k]=(await db.query(inventoryQueries[k])).rows;
 // GRANT order in an ACL array is immaterial and may change during pg_restore.
 result.catalog.acl=(await db.query(`select n.nspname,c.relname,c.relkind,c.relrowsecurity,pg_get_userbyid(c.relowner) owner,
  (select jsonb_agg(jsonb_build_array(pg_get_userbyid(x.grantor),case when x.grantee=0 then 'PUBLIC' else pg_get_userbyid(x.grantee) end,x.privilege_type,x.is_grantable)
    order by pg_get_userbyid(x.grantor),x.grantee,x.privilege_type,x.is_grantable)
   from aclexplode(coalesce(c.relacl,acldefault(case when c.relkind='S' then 'S'::"char" else 'r'::"char" end,c.relowner))) x) acl
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','v','S') and
  (n.nspname in ('public','auth','storage') or left(n.nspname,4)='app_' or left(n.nspname,3)='ai_') order by 1,2`)).rows;
 result.sequences={};
 for(const s of (await db.query("select schemaname,sequencename from pg_sequences where schemaname in ('public','auth','storage') or left(schemaname,4)='app_' or left(schemaname,3)='ai_' order by 1,2")).rows) {
  const name=`"${s.schemaname.replaceAll('"','""')}"."${s.sequencename.replaceAll('"','""')}"`;
  result.sequences[name]=(await db.query(`select last_value::text,is_called from ${name}`)).rows;
 }
 return result;
}
test('PG17 production-shaped inventory → backup → upgrade → member smoke → fresh restore equality', {skip:!process.env.DB_TEST_URL},async()=>{
 const base=realUrl();
 const container=process.env.DB_TEST_CONTAINER;
 assert.match(container??'',/^trip-record-pgtest-\d+-[1-3]$/);
 const db=await productionFixture();
 const directory=await mkdtemp(join(tmpdir(),'trip-record-launch-rehearsal-'));
 const target=new URL(base);target.pathname='/'+db.databaseName;
 const freshName=db.databaseName+'_restored';
 const admin=new pg.Client({connectionString:base.href});
 let fresh;
 try {
  await admin.connect();
  const prerequisites=await readFile(new URL('../../scripts/prod/restore-prerequisites.sql',import.meta.url),'utf8');
  // Model Supabase's providers on the synthetic source as well as the fresh target.
  await db.exec(prerequisites);
  // Exercise both a pre-existing Supabase publication and a missing rehearsal one,
  // including a column list and row filter from pg_publication_tables.
  await db.exec('create publication restore_probe; alter publication restore_probe add table public.trip_photos (id, day) where (day > 0)');
  for(const query of Object.values(inventoryQueries))await db.query(query);
  await preconditions(db,id(1));
  const before=await snapshot(db);
  const output=join(directory,'synthetic.dump');
  await backup(db,target.href,output,{clientContainer:container});
  const steps=await loadSteps({appOnly:process.env.DB_TEST_LAUNCH_AI!=='1'});
  await applySteps(db,steps,id(1),()=>{});await verify(db,steps);await smoke(db);
  await admin.query(`create database "${freshName}"`);
  // Same role catalogue is already present in this disposable server. A fresh Supabase
  // project requires role/ownership mapping documented in scripts/prod/backup.md.
  const freshUrl=new URL(base);freshUrl.pathname='/'+freshName;
  fresh=new pg.Client({connectionString:freshUrl.href});await fresh.connect();
  await fresh.query(prerequisites);
  await fresh.query('create publication supabase_realtime');
  const env=pgEnvironment(target.href);env.PGDATABASE=freshName;
  const remoteArchive=`/tmp/${freshName}.dump`,remoteList=`/tmp/${freshName}.list`;
  const clientArgs=['exec',...['PGUSER','PGPASSWORD','PGDATABASE','PGSSLMODE'].flatMap(k=>['-e',k]),container];
  try {
   await docker(['cp',output,`${container}:${remoteArchive}`],env);
   const toc=await docker([...clientArgs,'pg_restore','--list',remoteArchive],env);
   const list=join(directory,'restore.list');
   await writeFile(list,restoreList(toc),{mode:0o600,flag:'wx'});
   await docker(['cp',list,`${container}:${remoteList}`],env);
   await docker([...clientArgs,'pg_restore','--host=127.0.0.1','--port=5432','--exit-on-error','--single-transaction','--use-list',remoteList,'--dbname',freshName,remoteArchive],env);
  }finally{await docker(['exec',container,'rm','-f',remoteArchive,remoteList],env);}
  const catalog=JSON.parse(await readFile(`${output}.catalog.json`,'utf8'));
  await fresh.query(publicationRestoreSql(catalog.publication,{rehearsal:true}));
  const restored=await snapshot(fresh),difference=snapshotDifference(restored,before);
  if(difference)console.log(difference);
  assert.deepEqual(restored,before,difference||undefined);
  console.log('PRODUCTION_RESTORE_EQUALITY_PROVEN');
 }finally{
  if(fresh)await fresh.end();
  try{await admin.query(`drop database if exists "${freshName}" with (force)`);}finally{await admin.end();await db.close();await rm(directory,{recursive:true,force:true});}
 }
});
