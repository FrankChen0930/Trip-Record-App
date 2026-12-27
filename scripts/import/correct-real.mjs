import { proveRealReviewed } from './oracle-read.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { sql, request } from '../local/common.mjs';
import { perfEntry } from '../local/perf-results.mjs';
import { perfArgs, perfTarget } from '../local/perf-sql.mjs';
import { literal as q, rpc } from '../local/verify-support.mjs';
import { candidateFixture, dataSnapshot, reply } from './real-fixture.mjs';
import { serviceFor, previewFor } from './bench-real.mjs';
import { adaptCandidateReply } from '../../lib/import/ai-candidates.ts';
import { importRpc } from '../../lib/import/supabase.ts';
export async function correctness(o) {
 if(o.layer!=='p') throw new Error('LOCAL_PERF_LAYER_P_ONLY');
 const s=perfTarget();proveRealReviewed(s);
 const f=await candidateFixture(s,5),other=await candidateFixture(s,5),results=[];
 const check=async(name,fn)=>{
  try {await fn();results.push({name,result:'pass'});console.log(`PASS LOCAL_PERF_${name}`);}
  catch(error) {results.push({name,result:'failure',code:error.code??error.name});throw error;}
 };
 const owner=serviceFor(s,f.owner,f.trip),member=serviceFor(s,f.member,f.trip);
 const outsider=await f.actor('uninvited'),spectator=await f.actor('summary'),revoked=await f.actor('revoked');
 sql(s.DB_URL,`update trips set visibility='group_shared' where id=${q(f.trip)};
 insert into group_members(group_id,member_id,role) values(${q(f.group)},${q(spectator.member)},'member');
 insert into trip_participants(trip_id,member_id,kind) values(${q(f.trip)},${q(revoked.member)},'cross_group');
 delete from trip_participants where trip_id=${q(f.trip)} and member_id=${q(revoked.member)};`);
 const read=a=>importRpc(serviceFor(s,a,f.trip).client,'app_import_read',{p_trip:f.trip});
 const prepare=async(ctx,req)=>{
  const p=await ctx.service.preview(ctx.who,JSON.stringify(req));
  await importRpc(ctx.client,'app_import_prepare',{p_trip:f.trip,p_preview:p});return p;
 };
 const newRequest=()=>adaptCandidateReply(reply(),f.trip,{requestId:randomUUID(),pastedOn:'2026-12-27'});
 try {
  await check('IDENTITIES',async()=>{
   assert.equal((await read(f.owner)).places.length,5);assert.equal((await read(f.member)).places.length,5);
   const summary=await importRpc(serviceFor(s,spectator,f.trip).client,'app_trip_authorization_facts',{p_trip:f.trip});
   assert.equal(summary.id,f.trip);assert.equal(summary.organizerMemberId,null);assert.deepEqual(summary.participants,[]);
   for(const a of [spectator,outsider,revoked]) await assert.rejects(read(a),/IMPORT_FORBIDDEN/);
   await assert.rejects(importRpc(member.client,'app_import_read',{p_trip:other.trip}),/IMPORT_FORBIDDEN/);
   const anon=await request(s.API_URL,'/rest/v1/rpc/app_import_read',s.ANON_KEY,{method:'POST',body:{p_trip:f.trip}});assert.ok(!anon.ok);
  });
  await check('PRIVATE_RECORDS_ACCOUNT_SWITCH',async()=>{
   for(const [ctx,n] of [[owner,1],[member,2]]) {
    const req={schema_version:'1.0',request_id:randomUUID(),mode:'preview',target:{type:'trip',id:f.trip},items:[{client_ref:'note',kind:'note',payload:{title:`合成私人來源 ${n}`,text:'合成內容'},sources:[{field:'title',title:`合成來源 ${n}`,platform:'manual',visibility:'personal',obtained_on:'2026-12-27',status:'unconfirmed'}],depends_on:[]}]};
    const p=await prepare(ctx,req);await ctx.service.apply(ctx.who,p,['note'],p.hash);
   }
   const a=await read(f.owner),b=await read(f.member);
   assert.equal(a.records.length,1);assert.equal(b.records.length,1);
   assert.equal(a.records[0].sources[0].title,'合成來源 1');assert.equal(b.records[0].sources[0].title,'合成來源 2');
   assert.deepEqual(await read(f.owner),a);
   // Notes in this schema are shared trip data; only provenance records are actor-private.
  });
  await check('PREVIEW_ONLY_THREE_REPLAY_RACE',async()=>{
   const before=dataSnapshot(s,f.trip),p=await previewFor(s,f.owner,f.trip);
   assert.deepEqual(dataSnapshot(s,f.trip),before);
   const refs=p.preview.confirmableRefs.slice(0,3);
   const receipts=await Promise.all([p.service.apply(p.who,p.preview,refs,p.preview.hash),p.service.apply(p.who,p.preview,refs,p.preview.hash)]);
   assert.deepEqual(receipts[0],receipts[1]);assert.equal(receipts[0].createdIds.length,3);
   const afterConfirm=dataSnapshot(s,f.trip);
   assert.deepEqual(await p.service.apply(p.who,p.preview,refs,p.preview.hash),receipts[0]);
   assert.deepEqual(dataSnapshot(s,f.trip),afterConfirm);
   const fresh=serviceFor(s,f.owner,f.trip);assert.ok((await fresh.service.history(fresh.who,p.req)).some(r=>r.batchId===receipts[0].batchId));
   assert.equal(refs.length,3);assert.equal(afterConfirm.candidates.length-before.candidates.length,3);
   assert.equal(dataSnapshot(s,f.trip).candidates.length,8);
   assert.deepEqual(dataSnapshot(s,f.trip).votes,before.votes);assert.deepEqual(dataSnapshot(s,f.trip).itinerary,before.itinerary);
   await assert.rejects(member.service.apply(member.who,p.preview,refs,p.preview.hash),/Invalid preview/);
  });
  await check('VERSION_STATE_REVOKED_AFTER_PREVIEW',async()=>{
   for(const change of ['version','state','revoked']) {
    const req=newRequest();req.items=req.items.slice(3,6);const p=await prepare(member,req);
    if(change==='version') sql(s.DB_URL,`update trips set name=name||' 合成更新' where id=${q(f.trip)};`);
    if(change==='state') sql(s.DB_URL,`update trips set lifecycle='archived',manual_lifecycle='archived' where id=${q(f.trip)};`);
    if(change==='revoked') await importRpc(owner.client,'app_remove_trip_participant',{p_trip:f.trip,p_member:f.member.member});
    await assert.rejects(member.service.apply(member.who,p,p.confirmableRefs.slice(0,3),p.hash),/invalidated|VERSION_CONFLICT|IMPORT_FORBIDDEN/);
    if(change==='state') sql(s.DB_URL,`update trips set lifecycle='planning',manual_lifecycle=null where id=${q(f.trip)};`);
    if(change==='revoked') await importRpc(owner.client,'app_add_trip_participant',{p_trip:f.trip,p_member:f.member.member});
   }
   assert.equal(dataSnapshot(s,f.trip).candidates.length,8);
  });
  await check('UNDO_PRESERVES_VOTES_EDITS_PRIVATE_SCHEDULED',async()=>{
   const req=adaptCandidateReply(JSON.stringify({candidates:Array.from({length:5},(_,i)=>({name:`合成撤銷 ${i}`}))}),f.trip,{requestId:randomUUID(),pastedOn:'2026-12-27'});
   const p=await prepare(owner,req),r=await owner.service.apply(owner.who,p,p.confirmableRefs,p.hash);
   assert.equal(r.createdIds.length,5);
   const [voted,edited,privateId,scheduled,untouched]=req.items.map(i=>r.committed[i.client_ref]);
   const write=async(action,data)=>{
    const version=dataSnapshot(s,f.trip).trip.version;
    const response=await rpc(s,f.member,'app_pretrip_write',{p_trip:f.trip,p_action:action,p_data:data,p_expected_version:version});assert.ok(response.ok,'LOCAL_PERF_COMPANION_WRITE');
   };
   await write('vote',{candidateId:voted,preference:2});await write('private_note',{candidateId:privateId,privateNote:'合成私密提醒'});
   const patch=await request(s.API_URL,`/rest/v1/trip_bucket_list?id=eq.${edited}`,s.ANON_KEY,{method:'PATCH',token:f.member.session.access_token,body:{title:'合成旅伴已修改'}});assert.ok(patch.ok);
   // Synthetic plan setup only; placement still uses the real member JWT RPC.
   const plan=randomUUID();sql(s.DB_URL,`insert into trip_plans(id,trip_id,name) values(${q(plan)},${q(f.trip)},'合成方案');`);
   await write('place',{candidateId:scheduled,planId:plan,day:2,time:'13:45'});
   const before=dataSnapshot(s,f.trip),undo=await owner.service.undo(owner.who,req,r.batchId);
   assert.deepEqual(undo.undoableIds,[untouched]);
   const reasons=Object.fromEntries(undo.protectedRows.map(r=>[r.id,r.reasons]));
   for(const [id,reason] of [[voted,'voted'],[edited,'edited_later'],[privateId,'private_notes_by_others'],[scheduled,'placed']]) assert.ok(reasons[id]?.includes(reason));
   const after=dataSnapshot(s,f.trip);assert.deepEqual(after.votes,before.votes);assert.deepEqual(after.itinerary,before.itinerary);
   assert.ok(after.candidates.some(c=>c.id===edited&&c.title==='合成旅伴已修改'));
   assert.equal(sql(s.DB_URL,`select note from candidate_private_notes where candidate_id=${q(privateId)} and member_id=${q(f.member.member)};`,{readonly:true}).trim(),'合成私密提醒');
   assert.ok(!JSON.stringify(await read(f.owner)).includes('合成私密提醒'));
   const again=await owner.service.undo(owner.who,req,r.batchId);assert.equal(again.undoableIds.length,0);assert.ok(again.noopIds.includes(untouched));
  });
 } finally {
  mkdirSync('test-results/p4a1',{recursive:true});writeFileSync('test-results/p4a1/correctness.json',JSON.stringify({engine:'real PostgreSQL 17',trip:f.trip,results},null,2)+'\n');
  // Keep exact synthetic fixture IDs for coordinator inspection until p teardown.
 }
}
perfEntry({url:import.meta.url,run:()=>correctness(perfArgs(undefined,['run']))});
