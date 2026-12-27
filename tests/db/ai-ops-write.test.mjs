import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { writeFixture } from '../../scripts/ai-ops/write-fixture.mjs';
import { confirmationMetadataSQL } from '../../scripts/ai-ops/write-sql.mjs';
let f; const receipts=[];
before(async()=>{f=await writeFixture();});
after(async()=>f?.close());
const add=async(id,selected=['one','two','three'],role='organizer')=>{
 const s=await f.session(role);return {operation:'add_candidates',scope:{tripId:f.fixture.trip,requestId:id,expectedVersion:await s.version(f.fixture.trip)},
 candidates:['one','two','three'].map(clientRef=>({clientRef,name:`合成${id}-${clientRef}`,category:'attraction',mapIds:{osm:`synthetic-${id}-${clientRef}`}})),selectedRefs:selected};
};
const count=async()=>Number((await f.db.query('select count(*) n from trip_bucket_list where trip_id=$1',[f.fixture.trip])).rows[0].n);
async function apply(i,role='organizer') {
 const s=await f.session(role),p=await s.prepare(i);await (await f.session(role)).confirm(i.scope.tripId,p.authorizationId);
 const r=await (await f.session(role)).execute({...i,authorizationId:p.authorizationId});return {...r,authorizationId:p.authorizationId};
}
const undoInput=async(r,id)=>({operation:'undo_action',scope:{tripId:f.fixture.trip,requestId:id,expectedVersion:await (await f.session()).version(f.fixture.trip)},batchId:r.batchId,receiptId:r.batchId});
test('B baseline and new-object ACL; paste/preview/select zero/confirm do not write',async(t)=>{
 const metadata=(await f.db.query(confirmationMetadataSQL)).rows;
 for(const r of metadata) t.diagnostic(JSON.stringify({function:r.name,owner:r.owner,rolsuper:r.rolsuper,rolbypassrls:r.rolbypassrls}));
 assert.equal((await f.db.query("select md5(prosrc) d from pg_proc where oid='app_import_read(uuid)'::regprocedure")).rows[0].d,'7abf1fb0324e2c5c0ea49f4d31851ad8');
 const i=await add('zero',[]),n=await count(),s=await f.session(),p=await s.prepare(i);
 assert.equal(await count(),n);assert.equal(p.items.filter(x=>x.selected).length,0);
 await assert.rejects(s.execute({...i,authorizationId:p.authorizationId}),/CONFIRMATION_REQUIRED/);
 await s.confirm(f.fixture.trip,p.authorizationId);assert.equal(await count(),n);
 const r=await s.execute({...i,authorizationId:p.authorizationId});assert.equal(r.fullReceipt.createdIds.length,0);assert.equal(await count(),n);
 const acl=(await f.db.query("select has_function_privilege('anon','ai_ops_p4b2_execute(uuid,uuid,jsonb)','execute') anon,has_table_privilege('authenticated','ai_ops_p4b2.confirmations','select') readable")).rows[0];
 assert.deepEqual(acl,{anon:false,readable:false});
});
test('explicit selection, unknown cost NULL, no votes/scheduling, full receipt exact after new session and replay',async()=>{
 const i=await add('selected',['one','three']),n=await count(),r=await apply(i);receipts.push(r.fullReceipt);
 assert.equal(await count(),n+2);assert.equal(r.fullReceipt.createdIds.length,2);assert.equal(r.fullReceipt.pending.length,1);
 await f.db.query("update ai_ops_p4b2.confirmations set expires_at=now()-interval '1 second' where id=$1",[r.authorizationId]);
 const retry=await (await f.session()).execute({...i,authorizationId:r.authorizationId});assert.deepEqual(retry.fullReceipt,r.fullReceipt);assert.equal(retry.data.replayed,true);assert.equal(await count(),n+2);
 const rows=(await f.db.query('select price,(select count(*) from candidate_votes where candidate_id=c.id)::int votes,(select count(*) from trip_itinerary where candidate_id=c.id)::int scheduled from trip_bucket_list c where id=any($1::uuid[])',[r.fullReceipt.createdIds])).rows;
 assert.ok(rows.every(r=>r.price===null && r.votes===0 && r.scheduled===0));
 const sources=(await f.db.query('select source from import_sources where batch_id=$1',[r.fullReceipt.batchId])).rows;assert.equal(sources.length,2);assert.ok(sources.every(s=>s.source.platform==='ai' && s.source.status==='unconfirmed'));
 assert.deepEqual(Object.keys(r.data.receipt).sort(),['batchId','createdIds','receiptId','requestId','updatedIds']);
 const other={...i,candidates:i.candidates.map((c,n)=>n?c:{...c,name:'changed'})};
 await assert.rejects((await f.session()).execute({...other,authorizationId:r.authorizationId}),/CONFIRMATION_SCOPE_CHANGED/);
 const newVersion=await (await f.session()).version(f.fixture.trip);
 await assert.rejects((await f.session()).prepare({...other,scope:{...other.scope,expectedVersion:newVersion}}),/Idempotency content conflict|IDEMPOTENCY_CONTENT_CONFLICT/);
});
test('concurrent database confirms serialize; same prepared request has one full receipt',async()=>{
 const i=await add('concurrent'),n=await count(),s=await f.session(),p=await s.prepare(i);
 // PGlite is single-connection: concurrent promises exercise the same transactional guard, not PG17 lock contention.
 const args={p_trip:f.fixture.trip,p_action:'confirm',p_id:p.authorizationId};
 const actor=f.fixture.actors[0];await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user})]);await f.db.exec('set role authenticated');
 try {await Promise.all([f.db.query('select ai_ops_p4b2_confirmation($1,$2,$3)',Object.values(args)),f.db.query('select ai_ops_p4b2_confirmation($1,$2,$3)',Object.values(args))]);} finally {await f.db.exec('reset role');}
 const a=await s.execute({...i,authorizationId:p.authorizationId}),b=await s.execute({...i,authorizationId:p.authorizationId});
 assert.deepEqual(a.fullReceipt,b.fullReceipt);assert.equal(await count(),n+3);receipts.push(a.fullReceipt);
});
test('missing/forged confirmations, changed selection, cross-trip, account switch, MCP and identity JSON refuse',async()=>{
 const i=await add('bind'),s=await f.session(),p=await s.prepare(i),n=await count();
 await assert.rejects(s.execute({...i,authorizationId:f.fixture.crossDraft}),/CONFIRMATION_REQUIRED/);
 for(const patch of [{confirmed:true},{actor:'owner'},{channel:'human'},{grant:'write'}]) await assert.rejects(s.prepare({...i,...patch}),/INVALID_INPUT/);
 await s.confirm(f.fixture.trip,p.authorizationId);
 await assert.rejects(s.execute({...i,selectedRefs:['one'],authorizationId:p.authorizationId}),/CONFIRMATION_SCOPE_CHANGED/);
 await assert.rejects(s.execute({...i,scope:{...i.scope,tripId:f.fixture.secondTrip},authorizationId:p.authorizationId}),/NOT_FOUND|FORBIDDEN|CONFIRMATION_REQUIRED/);
 await assert.rejects((await f.session('member')).execute({...i,authorizationId:p.authorizationId}),/CONFIRMATION_REQUIRED/);
 await assert.rejects((await f.session('organizer','mcp')).prepare(i),/MCP_GRANT_REQUIRED/);
 for(const role of ['summary','uninvited','revoked']) await assert.rejects((await f.session(role)).prepare(i),/FORBIDDEN|NOT_FOUND/);
 assert.equal(await count(),n);
});
test('expiry, fresh version, revoked member and changed protection require confirmation again',async()=>{
 const i=await add('expired'),s=await f.session(),p=await s.prepare(i),n=await count();await s.confirm(f.fixture.trip,p.authorizationId);
 await f.db.query("update ai_ops_p4b2.confirmations set expires_at=now()-interval '1 second' where id=$1",[p.authorizationId]);
 await assert.rejects(s.execute({...i,authorizationId:p.authorizationId}),/RECONFIRM_REQUIRED/);
 const j=await add('stale'),q=await s.prepare(j);await s.confirm(f.fixture.trip,q.authorizationId);
 await f.db.query('update trips set name=name where id=$1',[f.fixture.trip]);await assert.rejects(s.execute({...j,authorizationId:q.authorizationId}),/invalidated|RECONFIRM_REQUIRED/);
 const k=await add('revoked-member',['one'],'member'),m=await f.session('member'),v=await m.prepare(k);await m.confirm(f.fixture.trip,v.authorizationId);
 await f.db.query('update trip_members set status=\'suspended\' where id=$1',[f.fixture.actors[1].member]);
 try {await assert.rejects((async()=> (await f.session('member')).execute({...k,authorizationId:v.authorizationId}))(),/MEMBER_REQUIRED|帳號|權限/);} finally {await f.db.query("update trip_members set status='active' where id=$1",[f.fixture.actors[1].member]);}
 assert.equal(await count(),n);
 const positive=await apply(await add('companion-positive',['one'],'member'),'member');assert.equal(positive.fullReceipt.actorId,f.fixture.actors[1].member);assert.equal(positive.fullReceipt.createdIds.length,1);
 const companion=await f.session('member'),u={operation:'undo_action',scope:{tripId:f.fixture.trip,requestId:'companion-undo',expectedVersion:await companion.version(f.fixture.trip)},batchId:positive.fullReceipt.batchId,receiptId:positive.fullReceipt.batchId};
 const up=await companion.prepare(u);await companion.confirm(f.fixture.trip,up.authorizationId);
 assert.equal((await companion.execute({...u,authorizationId:up.authorizationId})).data.undo.undoableIds.length,1);assert.equal(await count(),n);
});
test('refreshed preparation gets an immutable ID; an old App confirm cannot authorize it',async()=>{
 const i=await add('refresh'),s=await f.session(),p=await s.prepare(i);
 await f.db.query('update trips set name=name where id=$1',[f.fixture.trip]);
 const fresh={...i,scope:{...i.scope,expectedVersion:await s.version(f.fixture.trip)}},q=await s.prepare(fresh);
 assert.notEqual(q.authorizationId,p.authorizationId);
 await assert.rejects(s.confirm(f.fixture.trip,p.authorizationId),/RECONFIRM_REQUIRED/);
 await assert.rejects(s.execute({...fresh,authorizationId:q.authorizationId}),/CONFIRMATION_REQUIRED/);
 await s.confirm(f.fixture.trip,q.authorizationId);const r=await s.execute({...fresh,authorizationId:q.authorizationId});assert.equal(r.fullReceipt.createdIds.length,3);
});
test('add-only scope never fills an existing identity; dedupe makes no duplicate or update',async()=>{
 const i=await add('dedupe',['one']),r=await apply(i),s=await f.session(),n=await count();
 const repeat={...i,scope:{...i.scope,requestId:'dedupe-next',expectedVersion:await s.version(f.fixture.trip)}};
 const duplicate=await apply(repeat);assert.equal(duplicate.fullReceipt.createdIds.length,0);assert.equal(duplicate.fullReceipt.updatedIds.length,0);assert.equal(await count(),n);
 // Same identity with an existing manual edit must never be overwritten by this add-only operation.
 await f.db.query("update trip_bucket_list set title='合成手動名稱' where id=$1",[r.fullReceipt.createdIds[0]]);
 await assert.rejects(s.prepare({...repeat,scope:{...repeat.scope,requestId:'no-fill',expectedVersion:await s.version(f.fixture.trip)}}),/CANDIDATE_UPDATE_UNSUPPORTED|CANDIDATE_INVALID/);
 assert.equal(await count(),n);
});
test('list only own same-trip remaining batches; full undo of three; resend no changes',async()=>{
 const r=receipts[1],n=await count(),s=await f.session();
 const list=await s.listActivity({operation:'list_activity',tripId:f.fixture.trip,onlyOwnUndoableImportBatches:true});
 assert.ok(list.items.some(x=>x.batchId===r.batchId));assert.doesNotMatch(JSON.stringify(list),/digest|pending|sources|actorId|committed/);
 assert.ok(!(await (await f.session('member')).listActivity({operation:'list_activity',tripId:f.fixture.trip,onlyOwnUndoableImportBatches:true})).items.some(x=>x.batchId===r.batchId));
 await assert.rejects(s.listActivity({operation:'list_activity',tripId:f.fixture.trip,onlyOwnUndoableImportBatches:false}),/INVALID_INPUT/);
 const i=await undoInput(r,'undo-three'),p=await s.prepare(i);assert.equal(p.undo.undoableIds.length,3);assert.equal(await count(),n);
 await s.confirm(f.fixture.trip,p.authorizationId);const a=await s.execute({...i,authorizationId:p.authorizationId});assert.equal(a.data.undo.undoableIds.length,3);assert.equal(await count(),n-3);
 const b=await (await f.session()).execute({...i,authorizationId:p.authorizationId});assert.deepEqual(b.data.undo,a.data.undo);assert.equal(b.data.replayed,true);assert.equal(await count(),n-3);
 assert.ok(!(await s.listActivity({operation:'list_activity',tripId:f.fixture.trip,onlyOwnUndoableImportBatches:true})).items.some(x=>x.batchId===r.batchId));
});
test('partial undo protects votes, own/private notes, edits and draft foreign-key references; scope changes invalidate',async()=>{
 const r=(await apply(await add('mixed'))).fullReceipt,s=await f.session(),ids=r.createdIds;
 await f.db.query('insert into candidate_votes(trip_id,candidate_id,member_id,preference) values($1,$2,$3,0)',[f.fixture.trip,ids[0],f.fixture.actors[1].member]);
 const i=await undoInput(r,'undo-mixed'),p=await s.prepare(i);assert.equal(p.undo.undoableIds.length,2);assert.ok(p.undo.protectedRows[0].reasons.includes('voted'));
 await s.confirm(f.fixture.trip,p.authorizationId);
 await f.db.query("insert into candidate_private_notes(trip_id,candidate_id,member_id,note) values($1,$2,$3,'PRIVATE_SENTINEL')",[f.fixture.trip,ids[1],f.fixture.actors[1].member]);
 await assert.rejects(s.execute({...i,authorizationId:p.authorizationId}),/RECONFIRM_REQUIRED/);
 const fresh=await s.prepare({...i,scope:{...i.scope,expectedVersion:await s.version(f.fixture.trip)}});assert.equal(fresh.undo.undoableIds.length,1);
 await s.confirm(f.fixture.trip,fresh.authorizationId);const n=await count(),out=await s.execute({...i,authorizationId:fresh.authorizationId});
 assert.equal(await count(),n-1);assert.equal(out.data.undo.protectedRows.length,2);assert.doesNotMatch(JSON.stringify(out.data),/PRIVATE_SENTINEL|member_id|nickname/);
 const dependency=(await apply(await add('draft-protection'))).fullReceipt;
 await f.db.query("insert into trip_itinerary(trip_id,plan_id,candidate_id,day,location,item_type) values($1,$2,$3,3,'合成引用','activity')",[f.fixture.trip,f.fixture.draft,dependency.createdIds[0]]);
 await f.db.query("update trip_bucket_list set title='合成手動修改' where id=$1",[dependency.createdIds[1]]);
 await f.db.query("insert into candidate_private_notes(trip_id,candidate_id,member_id,note) values($1,$2,$3,'PRIVATE_OWN')",[f.fixture.trip,dependency.createdIds[2],f.fixture.actors[0].member]);
 const p2=await s.prepare(await undoInput(dependency,'undo-dependent'));assert.equal(p2.undo.protectedRows.length,3);assert.ok(p2.undo.protectedRows.some(x=>x.reasons.includes('placed')));assert.ok(p2.undo.protectedRows.some(x=>x.reasons.includes('edited_later')));assert.ok(p2.undo.protectedRows.some(x=>x.reasons.includes('own_private_note')));
});
test('direct authenticated input cannot set confirmed or turn add into fill',async()=>{
 const i=await add('rpc-boundary',['one']),s=await f.session(),p=await s.prepare(i),n=await count();
 const stored=(await f.db.query('select body from ai_ops_p4b2.confirmations where id=$1',[p.authorizationId])).rows[0].body;
 const actor=f.fixture.actors[0];await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user})]);await f.db.exec('set role authenticated');
 try {
  const mismatched=structuredClone(stored);mismatched.content.candidates[0].name='合成不符';mismatched.identity.candidates[0].name='合成不符';
  await assert.rejects(f.db.query("select ai_ops_p4b2_confirmation($1,'prepare',null,$2::jsonb)",[f.fixture.trip,JSON.stringify(mismatched)]),/INVALID_CONFIRMATION/);
  const forged={...stored,confirmed:true,actor:actor.user};
  const response=(await f.db.query("select ai_ops_p4b2_confirmation($1,'prepare',null,$2::jsonb) c",[f.fixture.trip,JSON.stringify(forged)])).rows[0].c;
  assert.equal(response.confirmed,false);
  await assert.rejects(f.db.query('select ai_ops_p4b2_execute($1,$2,$3::jsonb)',[f.fixture.trip,response.id,JSON.stringify({preview:stored.preview,operations:[]})]),/CONFIRMATION_REQUIRED/);
  await f.db.query("select ai_ops_p4b2_confirmation($1,'confirm',$2)",[f.fixture.trip,response.id]);
  await assert.rejects(f.db.query('select ai_ops_p4b2_execute($1,$2,$3::jsonb)',[f.fixture.trip,response.id,JSON.stringify({preview:stored.preview,operations:[{clientRef:'one',kind:'candidate',action:'fill',targetId:f.fixture.candidates[0],payload:{address:'合成'}}]})]),/CONFIRMATION_SCOPE_CHANGED/);
 } finally {await f.db.exec('reset role');}
 assert.equal(await count(),n);
 const r=(await apply(await add('undo-receipt-bind'))).fullReceipt,u=await undoInput(r,'undo-receipt-check'),up=await s.prepare(u);await s.confirm(f.fixture.trip,up.authorizationId);
 await f.db.query("update app_import.batches set receipt=receipt||'{\"synthetic_receipt_revision\":1}'::jsonb where id=$1",[r.batchId]);
 const beforeUndo=await count();await assert.rejects(s.execute({...u,authorizationId:up.authorizationId}),/RECONFIRM_REQUIRED/);assert.equal(await count(),beforeUndo);
 const fresh=await s.prepare(u);assert.notEqual(fresh.authorizationId,up.authorizationId);await s.confirm(f.fixture.trip,fresh.authorizationId);
 assert.equal((await s.execute({...u,authorizationId:fresh.authorizationId})).data.undo.undoableIds.length,3);
});
for(const mutation of ['missing','duplicate','extra']) test(`complete confirmed operation set rejects ${mutation} item without consuming confirmation`,async()=>{
 const i=await add(`set-${mutation}`),s=await f.session(),p=await s.prepare(i),n=await count();
 let row=(await f.db.query('select body,effective_operations from ai_ops_p4b2.confirmations where id=$1',[p.authorizationId])).rows[0];
 assert.equal(row.effective_operations,null);
 await s.confirm(f.fixture.trip,p.authorizationId);
 row=(await f.db.query('select body,effective_operations from ai_ops_p4b2.confirmations where id=$1',[p.authorizationId])).rows[0];
 const operations=structuredClone(row.effective_operations);assert.equal(operations.length,3);
 if(mutation==='missing') operations.pop();
 if(mutation==='duplicate') operations[2]=structuredClone(operations[0]); // Equal cardinality still fails.
 if(mutation==='extra') operations.push({...operations[0],clientRef:'unselected'});
 const actor=f.fixture.actors[0];await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user})]);await f.db.exec('set role authenticated');
 try {
  await assert.rejects(f.db.query('select ai_ops_p4b2_execute($1,$2,$3::jsonb)',[f.fixture.trip,p.authorizationId,JSON.stringify({preview:row.body.preview,operations,receipt:{}})]),/CONFIRMATION_SCOPE_CHANGED/);
 } finally {await f.db.exec('reset role');}
 assert.equal(await count(),n);
 assert.equal((await f.db.query('select result from ai_ops_p4b2.confirmations where id=$1',[p.authorizationId])).rows[0].result,null);
 const result=await s.execute({...i,authorizationId:p.authorizationId});assert.equal(result.fullReceipt.createdIds.length,3);assert.equal(await count(),n+3);
});
test('confirmation stores only effective operations; selected batch duplicate remains unwritten',async()=>{
 const i=await add('set-dedupe');i.candidates[1]={...i.candidates[0],clientRef:'two'};
 const s=await f.session(),p=await s.prepare(i),n=await count();
 assert.equal(p.items.find(x=>x.clientRef==='two').classification,'DUPLICATE');
 await s.confirm(f.fixture.trip,p.authorizationId);
 const ops=(await f.db.query('select effective_operations from ai_ops_p4b2.confirmations where id=$1',[p.authorizationId])).rows[0].effective_operations;
 assert.deepEqual(ops.map(x=>x.clientRef),['one','three']);
 const result=await s.execute({...i,authorizationId:p.authorizationId});assert.equal(result.fullReceipt.createdIds.length,2);assert.equal(await count(),n+2);
 assert.equal(Object.hasOwn(result.fullReceipt.committed,'two'),false);
 const replay=await s.execute({...i,authorizationId:p.authorizationId});assert.deepEqual(replay.fullReceipt,result.fullReceipt);assert.equal(await count(),n+2);
});
test('draft blocker fails before DB work, including Day 0 and invalid references; rollback new objects only',async()=>{
 const s=await f.session(),n=await count();
 for(const patch of [{},{day:0},{candidateRef:f.fixture.crossDraft},{planRef:f.fixture.official}]) await assert.rejects(s.prepare({operation:'create_plan_draft',...patch}),/DRAFT_IMPORT_UNSUPPORTED/);
 assert.equal(await count(),n);
 const before=(await f.db.query('select count(*)::int n from app_import.batches')).rows;
 await f.db.exec(await readFile('supabase/phase4b2/20261228000200_confirmations.rollback.sql','utf8'));
 assert.deepEqual((await f.db.query('select count(*)::int n from app_import.batches')).rows,before);
 assert.equal((await f.db.query("select to_regnamespace('ai_ops_p4b2') ns")).rows[0].ns,null);
 assert.equal((await f.db.query("select md5(prosrc) d from pg_proc where oid='app_import_read(uuid)'::regprocedure")).rows[0].d,'7abf1fb0324e2c5c0ea49f4d31851ad8');
});
