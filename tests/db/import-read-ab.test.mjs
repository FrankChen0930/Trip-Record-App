import test from 'node:test';
import assert from 'node:assert/strict';
import { stagingDatabase } from './staging-bootstrap.mjs';
import { runAB, csv, csvHeader } from '../../scripts/import/ab-read-run.mjs';
import { manifest, source } from '../../scripts/import/ab-read-sql.mjs';
import { createHash } from 'node:crypto';
for(const size of [5,50,200])test(`read A/B/A/B ${size}: independent full oracle, RLS, private records, revocation, exact rollback`,async()=>{
 const db=await stagingDatabase();
 try {console.log(csvHeader);await runAB(db,size,row=>console.log(csv(row)));}finally{await db.close();}
});
test('independent rollback is byte-exact reviewed body; both manifest hashes hold',async()=>{
 const reviewed=await import('node:fs/promises').then(fs=>fs.readFile('supabase/phase4a1/20261227000100_import_read_perf.sql','utf8'));
 const body=s=>s.split('as $$')[1].split('$$;')[0];
 assert.equal(body(source('rollback')),body(reviewed));
 assert.equal(createHash('md5').update(body(source('apply'))).digest('hex'),manifest.candidate_md5);
 assert.equal(createHash('md5').update(body(source('rollback'))).digest('hex'),manifest.reviewed_md5);
});
test('candidate guards reject wrong direction and preserve definitions/ACL when transaction verification fails',async()=>{
 const { installReviewed }=await import('../../scripts/import/ab-read-run.mjs');
 const { metadata, switchSQL }=await import('../../scripts/import/ab-read-sql.mjs');
 const db=await stagingDatabase();
 try {
  await installReviewed(db);const before=await metadata(db);
  await assert.rejects(db.exec(switchSQL('rollback',before)),/PHASE4B_FUNCTION_DRIFT/);await db.exec('rollback');
  assert.deepEqual(await metadata(db),before);
  await db.exec('grant execute on function app_import_read(uuid) to anon');
  await assert.rejects(db.exec(switchSQL('apply',before)),/PHASE4B_FUNCTION_DRIFT/);await db.exec('rollback');
  await db.exec('revoke execute on function app_import_read(uuid) from anon');assert.deepEqual(await metadata(db),before);
  await db.exec(switchSQL('apply',before));const candidate=await metadata(db);
  await assert.rejects(db.exec(switchSQL('apply',before)),/PHASE4B_FUNCTION_DRIFT/);await db.exec('rollback');
  assert.deepEqual(await metadata(db),candidate);
  await db.exec(switchSQL('rollback',before));assert.deepEqual(await metadata(db),before);
 } finally {await db.close();}
});
