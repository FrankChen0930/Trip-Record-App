/** Offline RLS/RPC fixture; opt-in real DB only through the disposable test runner. */
import { readFile } from 'node:fs/promises';
import { writeFixture } from './write-fixture.mjs';
import { functionSnapshotSQL } from '../local/perf-sql.mjs';
import { rlsSnapshotSQL } from '../import/ab-read-sql.mjs';
import { draftTransaction } from './draft-sql.mjs';
export const draftApply='supabase/phase4b3/20261228000300_drafts.sql';
export const draftRollback='supabase/phase4b3/20261228000300_drafts.rollback.sql';
export async function draftFixture(options) {
 const f=await writeFixture(options);
 try {
  const baseline=(await f.db.query(functionSnapshotSQL)).rows[0].jsonb_agg,policies=(await f.db.query(rlsSnapshotSQL)).rows[0].jsonb_build_object;
  await f.db.exec(draftTransaction(await readFile(draftApply,'utf8'),baseline,policies));return f;
 }
 catch(e) {await f.close();throw e;}
}
export async function applyInternal(f,i,role='organizer') {
 const s=await f.session(role),p=await s.prepare(i);
 await (await f.session(role)).confirm(i.scope.tripId,p.authorizationId);
 return {...await (await f.session(role)).execute({...i,authorizationId:p.authorizationId}),authorizationId:p.authorizationId,input:i};
}
export async function draftInput(f,id,placements,name='合成草案') {
 return {operation:'create_plan_draft',scope:{tripId:f.fixture.trip,requestId:id,expectedVersion:await (await f.session()).version(f.fixture.trip)},name,active:false,placements};
}
