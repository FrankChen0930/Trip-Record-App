/** Offline permission comparison only; writes no credentials or environment values. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { writeFixture } from './write-fixture.mjs';
import { permissionSQL, draftTransaction } from './draft-sql.mjs';
import { functionSnapshotSQL } from '../local/perf-sql.mjs';
import { rlsSnapshotSQL } from '../import/ab-read-sql.mjs';
export async function auditDraft() {
 const f=await writeFixture();
 try {
  const read=async sql=>(await f.db.query(sql)).rows[0];
  const before=(await read(permissionSQL)).jsonb_build_object;
  const baseline=(await read(functionSnapshotSQL)).jsonb_agg,policies=(await read(rlsSnapshotSQL)).jsonb_build_object;
  await f.db.exec(draftTransaction(await readFile('supabase/phase4b3/20261228000300_drafts.sql','utf8'),baseline,policies));
  const after=(await read(permissionSQL)).jsonb_build_object;
  for(const r of after.functions){assert.equal(r.owner,'ai_ops_p4b3_writer');assert.equal(r.rolbypassrls,false);assert.equal(r.rolsuper,false);}
  assert.deepEqual((await read(rlsSnapshotSQL)).jsonb_build_object,policies);
  await f.db.exec(draftTransaction(await readFile('supabase/phase4b3/20261228000300_drafts.rollback.sql','utf8'),baseline,policies));
  const rollback=(await read(permissionSQL)).jsonb_build_object;assert.deepEqual(rollback,before);
  return {environment:'PGlite only; not PG17 or Supabase Auth',before,after,rollbackExact:true,oldFunctionsExact:true,policiesExact:true};
 }finally{await f.close();}
}
if(process.argv[1] && new URL(import.meta.url).pathname===process.argv[1]) console.log(JSON.stringify(await auditDraft(),null,2));
