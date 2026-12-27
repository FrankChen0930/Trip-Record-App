/** Coordinator only: exact p, synthetic seed, caller JWT. Never imported in mock mode. */
import assert from 'node:assert/strict';
import { realRunner } from './real.mjs';
import { internalSession } from './write-session.ts';
import { perfTarget } from '../local/perf-sql.mjs';
import { sql } from '../local/common.mjs';
import { literal as q } from '../local/verify-support.mjs';
import { confirmationSql } from './write-sql.mjs';
export async function writeRealRunner() {
 confirmationSql({layer:'p',command:'status'});
 const runner=await realRunner(),target=perfTarget(),f=runner.fixture;
 const owner=await runner.session('organizer');let ready=false;
 for(const deadline=Date.now()+30000;Date.now()<deadline;) {
  const response=await owner.client.rpc('ai_ops_p4b2_undo_preview',{p_trip:f.trip,p_batch:f.batch});
  if(response.error?.message==='BATCH_FORBIDDEN') {ready=true;break;}
  if(response.error?.code!=='PGRST202') throw new Error('P4B2_RPC_NOT_READY');
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 if(!ready) throw new Error('P4B2_RPC_NOT_READY');
 return {...runner,concurrent:true,close:async()=>{},session:async(role='organizer',channel='human')=>{
  const s=await runner.session(role);return internalSession(s.client,s.token,channel);
 },expireConfirmation:async authorizationId=>{
  assert.match(authorizationId,/^[0-9a-f-]{36}$/);
  const expired=sql(target.DB_URL,`update ai_ops_p4b2.confirmations set expires_at=now()-interval '1 second' where id=${q(authorizationId)} and trip=${q(f.trip)} and actor=${q(f.actors[0].user)} and result is null returning id;`).trim();assert.equal(expired,authorizationId);
 },protectCandidate:async candidateId=>{
  assert.match(candidateId,/^[0-9a-f-]{36}$/);
  // This fixture-only mutation can vote only on this synthetic owner's imported candidate.
  const voted=sql(target.DB_URL,`insert into candidate_votes(trip_id,candidate_id,member_id,preference)
   select ${q(f.trip)},c.id,${q(f.actors[1].member)},0 from trip_bucket_list c
   where c.id=${q(candidateId)} and c.trip_id=${q(f.trip)} and exists(select 1 from app_import.changes ch join app_import.batches b on b.id=ch.batch where ch.target=c.id and b.actor=${q(f.actors[0].user)} and b.trip=${q(f.trip)}) returning candidate_id;`).trim();
  assert.equal(voted,candidateId);
 }};
}
