/** No remote URLs. --pglite only here; PG17 uses tests/db through the guarded existing runner. */
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { stagingDatabase } from '../../tests/db/staging-bootstrap.mjs';
import { loadLayer, fileSql } from '../staging/common.mjs';
import { perfManifest, perfTransaction, assertPrivileges } from '../local/perf-sql.mjs';
import { metadata, switchSQL, candidateStatements, planCounts, rlsSnapshotSQL } from './ab-read-sql.mjs';
import { fixture } from './ab-read-fixture.mjs';
export async function installReviewed(db) {
 for(const f of (await loadLayer('upgrade')).files)await db.exec(await fileSql(f));
 const original=await metadata(db);
 await db.exec(perfTransaction(await readFile(perfManifest().apply.path,'utf8'),original,'apply'));
}
export const csvHeader='engine,size,actor,phase,variant,iteration,ms,candidate_scans,candidate_rows,shared_hit_blocks,shared_read_blocks';
export function csv(row) {return ['engine','size','actor','phase','variant','iteration','ms','candidate_scans','candidate_rows','shared_hit_blocks','shared_read_blocks'].map(k=>row[k]??'').join(',');}
export async function runAB(db,size,emit=()=>{}) {
 await installReviewed(db);
 const f=await fixture(db,size),baseline=await metadata(db);
 const policies=async()=>f.q(rlsSnapshotSQL);
 const security=await policies();
 const engine=db.openPeer?'PG17':'PGlite';
 if(db.openPeer)assert.equal(Number((await f.q("select current_setting('server_version_num')::int v"))[0].v)/10000|0,17);
 const results=[];
 const push=r=>{const row={engine,size,...r};results.push(row);emit(row);};
 async function verify(excluded=[],unknown=[]) {
  for(const actor of [1,2])assert.deepEqual(await f.as(actor,f.read),await f.expected(actor,excluded,unknown));
  await f.denied();
 }
 await verify();
 // Untimed equality, role setup and warmup. Only the RPC query is timed.
 for(let iteration=0;iteration<4;iteration++) {
  const variant=iteration%2?'B':'A';
  if(iteration)await db.exec(switchSQL(variant==='B'?'apply':'rollback',baseline));
  assertPrivileges(baseline,await metadata(db));
  await verify();
  for(const actor of [1,2]) {
   const expected=await f.expected(actor);
   await f.as(actor,async()=>{
    assert.deepEqual(await f.read(),expected);
    const start=performance.now(),actual=await f.read(),ms=performance.now()-start;
    assert.deepEqual(actual,expected);
    push({actor,phase:'timing',variant,iteration,ms:ms.toFixed(3)});
   });
  }
 }
 await db.exec(switchSQL('rollback',baseline));
 // Independent plan pass. Real row type and identical adapter RLS, no helper rewrites.
 for(const variant of ['A','B']) {
  const which=variant==='A'?'rollback':'apply';
  if(variant==='B')await db.exec(switchSQL('apply',baseline));
  for(const actor of [1,2])await f.as(actor,async()=>{
   await db.exec('set role app_import_adapter');
   const totals={candidate_scans:0,candidate_rows:0,shared_hit_blocks:0,shared_read_blocks:0};
   for(const statement of candidateStatements(which,f.trip)) {
    const p=(await f.q('explain(analyze,buffers,format json) '+statement))[0]['QUERY PLAN'][0].Plan;
    const c=planCounts(p);
    for(const key of Object.keys(totals))totals[key]+=c[key]??0;
   }
   push({actor,phase:'candidate_plan',variant,...totals});
  });
 }
 await db.exec(switchSQL('rollback',baseline));
 assert.deepEqual(await policies(),security);
 await f.edgeCases();
 const edgePolicies=await policies(),edgeExpected=new Map();
 for(const variant of ['A','B','A','B','A']) {
  if(variant==='B')await db.exec(switchSQL('apply',baseline));
  else if((await metadata(db)).find(x=>x.signature==='app_import_read(uuid)').definition!==baseline.find(x=>x.signature==='app_import_read(uuid)').definition)await db.exec(switchSQL('rollback',baseline));
  await verify(f.excluded,f.unknown);
  for(const actor of [1,2]) {
   const actual=await f.as(actor,f.read);
   if(edgeExpected.has(actor))assert.deepEqual(actual,edgeExpected.get(actor));else edgeExpected.set(actor,actual);
   const text=JSON.stringify(actual);
   assert.ok(!text.includes(`AB private ${actor===1?2:1}`));assert.ok(!text.includes('AB private note'));
  }
  assertPrivileges(baseline,await metadata(db));
  assert.deepEqual(await policies(),edgePolicies);
 }
 assert.deepEqual(await metadata(db),baseline);
 // Plan evidence must show the actual single scan hypothesis, not just lower wall time.
 for(const actor of [1,2]) {
  const a=results.find(r=>r.phase==='candidate_plan'&&r.variant==='A'&&r.actor===actor);
  const b=results.find(r=>r.phase==='candidate_plan'&&r.variant==='B'&&r.actor===actor);
  assert.equal(a.candidate_scans,2);assert.equal(b.candidate_scans,1);
  assert.equal(a.candidate_rows,size*2);assert.equal(b.candidate_rows,size);
 }
 return results;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
 assert.deepEqual(process.argv.slice(2),['--pglite']);assert.ok(!process.env.DB_TEST_URL,'PGLITE_ONLY');
 console.log(csvHeader);
 for(const size of [5,50,200]) {
  const db=await stagingDatabase();
  try {await runAB(db,size,row=>console.log(csv(row)));}finally{await db.close();}
 }
}
