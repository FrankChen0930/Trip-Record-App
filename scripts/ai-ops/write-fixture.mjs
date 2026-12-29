/** Offline fixture, real RLS/RPCs. No env files or network. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pgliteFixture } from './pglite.mjs';
import { internalSession } from './write-session.ts';
import { perfManifest, functionSnapshotSQL } from '../local/perf-sql.mjs';
import { confirmationManifest, confirmationTransaction, assertConfirmationMetadata, confirmationMetadataSQL } from './write-sql.mjs';
import { rlsSnapshotSQL, manifest as bManifest } from '../import/ab-read-sql.mjs';
import { createHash } from 'node:crypto';
export async function installWriteFixture(db) {
 for(const m of [perfManifest(),bManifest]) {
  const source=await readFile(m.apply.path,'utf8');assert.equal(createHash('sha256').update(source).digest('hex'),m.apply.sha256);
  await db.exec(source);
 }
 assert.equal((await db.query("select md5(prosrc) digest from pg_proc where oid='public.app_import_read(uuid)'::regprocedure")).rows[0].digest,bManifest.candidate_md5);
 const m=confirmationManifest(),baseline=(await db.query(functionSnapshotSQL)).rows[0].jsonb_agg,policies=(await db.query(rlsSnapshotSQL)).rows[0].jsonb_build_object;
 await db.exec(confirmationTransaction(await readFile(m.apply.path,'utf8'),baseline,policies));
 assertConfirmationMetadata((await db.query(confirmationMetadataSQL)).rows,m);
 await db.exec('update app_import.state set enabled=true');
}
export function importTestClient(db,base,actor) {
 return {...base,rpc(name,args={}) {
  if(!/^app_import_(access|read|prepare|preview|history|apply|undo)$|^ai_ops_p4b2_(confirmation|execute|undo_preview)$|^ai_ops_p4b3_draft$/.test(name)) return base.rpc(name,args);
  return (async()=>{
   try {
    await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role:'authenticated'})]);
    await db.exec('set role authenticated');
    try {
     const values=Object.values(args).map(v=>v!==null && typeof v==='object'?JSON.stringify(v):v);
     const r=await db.query(`select public.${name}(${Object.keys(args).map((key,n)=>{if(!/^p_[a-z_]+$/.test(key))throw new Error('OFFLINE_ARGS');return key+'=> $'+(n+1);}).join(',')}) value`,values);
     return {data:r.rows[0].value,error:null};
    } finally {await db.exec('reset role');}
   } catch(e) {return {data:null,error:{message:e.message}};}
  })();
 }};
}
export async function writeFixture(options) {
 // Prototype confirmation migrations are tested in their original isolated schema.
 // The production AI suites separately install 01–06 and exercise the same operations.
 const f=await pgliteFixture({...options,mates:false});
 try {
  await installWriteFixture(f.db);
  const roleNames=['organizer','member','summary','uninvited','revoked'];
  const session=async(role='organizer',channel='human')=>{
   const actor=f.fixture.actors[roleNames.indexOf(role)];
   return internalSession(importTestClient(f.db,f.client(role),actor),`offline-${actor.user}`,channel);
  };
  return {...f,session,close:()=>f.db.close()};
 } catch(e) {await f.db.close();throw e;}
}
