import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { draftFixture, draftInput, applyInternal, draftRollback } from '../../scripts/ai-ops/draft-fixture.mjs';
import { freshDraftTrip } from '../../scripts/ai-ops/draft-demo.mjs';
import { extraIds } from '../../scripts/ai-ops/scenario.mjs';
import { confirmationMetadataSQL } from '../../scripts/ai-ops/write-sql.mjs';
let f,candidate,crossCandidate;
before(async()=>{
 f=await draftFixture({disposableReal:true});
 candidate=f.fixture.candidates?.[0] ?? (await f.db.query('select id from trip_bucket_list where trip_id=$1 and deleted_at is null limit 1',[f.fixture.trip])).rows[0].id;
 // Keep official plan/activities; remove only preset synthetic draft to free the slot.
 await f.db.query('delete from trip_itinerary where plan_id=$1',[f.fixture.draft]);
 await f.db.query('delete from trip_plans where id=$1',[f.fixture.draft]);
 await f.db.query('update app_destinations.settings set day_zero=false where trip_id=$1',[f.fixture.trip]);
 crossCandidate=(await f.db.query("insert into trip_bucket_list(trip_id,title,category) values($1,'合成跨旅程候選','attraction') returning id",[f.fixture.secondTrip])).rows[0].id;
});
after(async()=>f?.close());
const stop=(day=3,start='10:00',end='11:00')=>({candidateId:candidate,day,start,end});
async function business() {
 return (await f.db.query(`select jsonb_build_object('trips',(select jsonb_agg(t order by id) from trips t),'plans',(select jsonb_agg(t order by id) from trip_plans t),'items',(select jsonb_agg(t order by id) from trip_itinerary t),'batches',(select jsonb_agg(t order by id) from app_import.batches t)) b`)).rows[0].b;
}
async function remove(r,id) {
 return applyInternal(f,{operation:'undo_action',scope:{tripId:f.fixture.trip,requestId:id,expectedVersion:await (await f.session()).version(f.fixture.trip)},batchId:r.fullReceipt.batchId,receiptId:r.fullReceipt.batchId});
}
test('restricted owners, exact EXECUTE, private confirmation ACL and actual RLS',async(t)=>{
 for(const row of (await f.db.query(confirmationMetadataSQL)).rows) {
  assert.equal(row.owner,'ai_ops_p4b3_writer');assert.equal(row.rolsuper,false);assert.equal(row.rolbypassrls,false);assert.equal(row.anon,false);assert.equal(row.public_execute,false);assert.equal(row.authenticated,true);
  t.diagnostic(JSON.stringify(row));
 }
 assert.deepEqual((await f.db.query("select rolcanlogin,rolsuper,rolbypassrls,rolinherit from pg_roles where rolname='ai_ops_p4b3_writer'")).rows[0],{rolcanlogin:false,rolsuper:false,rolbypassrls:false,rolinherit:false});
 assert.equal((await f.db.query("select count(*)::int n from pg_class where relnamespace='public'::regnamespace and relowner='ai_ops_p4b3_writer'::regrole")).rows[0].n,0);
 const acl=(await f.db.query("select has_table_privilege('authenticated','ai_ops_p4b2.confirmations','select') old,has_table_privilege('authenticated','ai_ops_p4b3.confirmations','select') new,has_function_privilege('anon','ai_ops_p4b3_draft(uuid,text,uuid,jsonb)','execute') anon")).rows[0];assert.deepEqual(acl,{old:false,new:false,anon:false});
 // A definer using this role sees zero rows after revocation, independent of wrapper guard.
 await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.fixture.actors[3].user})]);await f.db.exec('set role ai_ops_p4b3_writer');
 try {assert.equal((await f.db.query('select count(*)::int n from trip_bucket_list where trip_id=$1',[f.fixture.trip])).rows[0].n,0);assert.equal((await f.db.query('select count(*)::int n from trip_plans where trip_id=$1',[f.fixture.trip])).rows[0].n,0);}finally {await f.db.exec('reset role');}
});
test('atomic non-active draft, explicit bindings, full receipt replay after new session; undo children and plan',async()=>{
 const before=await business(),i=await draftInput(f,'draft-positive',[stop()]),r=await applyInternal(f,i),receipt=r.fullReceipt;
 assert.ok(receipt.draftId);assert.equal(receipt.createdIds.length,2);
 const rows=(await f.db.query('select * from trip_itinerary where plan_id=$1',[receipt.draftId])).rows;
 assert.equal(rows.length,1);assert.equal(rows[0].candidate_id,candidate);assert.equal(rows[0].day,3);
 const after=await business();
 assert.deepEqual(after.trips.map(row=>({...row,version:0})),before.trips.map(row=>({...row,version:0})));
 assert.ok(after.trips.find(t=>t.id===f.fixture.trip).version>before.trips.find(t=>t.id===f.fixture.trip).version);
 assert.deepEqual(after.items.filter(t=>t.plan_id!==receipt.draftId),before.items);
 await f.db.query("update ai_ops_p4b3.confirmations set expires_at=now()-interval '1 second' where id=$1",[r.authorizationId]);
 const s=await f.session();const replay=await s.execute({...i,authorizationId:r.authorizationId});assert.deepEqual(replay.fullReceipt,receipt);assert.equal(replay.data.replayed,true);
 await assert.rejects(s.execute({...i,name:'另一內容',authorizationId:r.authorizationId}),/CONFIRMATION_SCOPE_CHANGED/);
 const undone=await remove(r,'undo-positive');assert.equal(undone.data.undo.undoableIds.length,2);assert.equal(undone.data.undo.protectedRows.length,0);
 assert.deepEqual((await business()).plans,before.plans);assert.deepEqual((await business()).items,before.items);
});
test('all stops validate before insert: late invalid ref, cross trip, recycled, time conflict, range; no receipt/version/data change',async()=>{
 const s=await f.session(),base=await business();
 const cross=crossCandidate;
 for(const [id,placements] of [['late-ref',[stop(),{...stop(3,'12:00','13:00'),candidateId:cross}]],['overlap',[stop(),stop(3,'10:30','11:30')]],['day-zero-off',[stop(0)]],['late-day',[stop(99)]]]) {
  const i=await draftInput(f,id,placements);await assert.rejects(s.prepare(i),/DRAFT_CANDIDATE_FORBIDDEN|DRAFT_TIME_CONFLICT|DATE_OUT_OF_RANGE/);assert.deepEqual(await business(),base);
 }
 const recycled=await business();await assert.rejects(s.prepare(await draftInput(f,'recycled',[{...stop(),candidateId:extraIds(f.fixture).deleted}])),/DRAFT_CANDIDATE_FORBIDDEN/);assert.deepEqual(await business(),recycled);
});
test('Day 0 on/off, month boundary, first/last day and preview settings invalidation',async()=>{
 await f.db.query("update trips set start_date='2035-01-30',end_date='2035-02-02',start_timezone='Asia/Seoul' where id=$1",[f.fixture.trip]);
 for(const zero of [false,true]) {
  await f.db.query('insert into app_destinations.settings(trip_id,day_zero) values($1,$2) on conflict(trip_id) do update set day_zero=excluded.day_zero',[f.fixture.trip,zero]);
  const first=zero?0:1,i=await draftInput(f,'days-'+zero,[stop(first),stop(first+3,'12:00','13:00')]),r=await applyInternal(f,i);
  const rows=(await f.db.query('select import_data from trip_itinerary where plan_id=$1 order by day',[r.fullReceipt.draftId])).rows;
  assert.deepEqual(rows.map(r=>r.import_data.date),['2035-01-30','2035-02-02']);assert.ok(rows.every(r=>r.import_data.timezone==='Asia/Seoul'));
  await remove(r,'undo-days-'+zero);
 }
 const s=await f.session(),i=await draftInput(f,'setting-stale',[stop(1)]),p=await s.prepare(i);await s.confirm(f.fixture.trip,p.authorizationId);
 await f.db.query('update app_destinations.settings set day_zero=false where trip_id=$1',[f.fixture.trip]);
 const b=await business();await assert.rejects(s.execute({...i,authorizationId:p.authorizationId}),/RECONFIRM_REQUIRED/);assert.deepEqual(await business(),b);
});
test('confirmation boundaries: expiry, version, account switch, revoke after confirm, unauthorized and MCP',async()=>{
 const s=await f.session();
 for(const kind of ['expiry','version','revoke']) {
  const i=await draftInput(f,kind,[stop()]),p=await s.prepare(i);await s.confirm(f.fixture.trip,p.authorizationId);
  if(kind==='expiry') await f.db.query("update ai_ops_p4b3.confirmations set expires_at=now()-interval '1 second' where id=$1",[p.authorizationId]);
  if(kind==='version') await f.db.query('update trips set name=name where id=$1',[f.fixture.trip]);
  if(kind==='revoke') await f.db.query("update trip_members set status='suspended' where id=$1",[f.fixture.actors[0].member]);
  const b=await business();await assert.rejects(s.execute({...i,authorizationId:p.authorizationId}),/RECONFIRM_REQUIRED|MEMBER_REQUIRED|權限|帳號/);assert.deepEqual(await business(),b);
  if(kind==='revoke') await f.db.query("update trip_members set status='active' where id=$1",[f.fixture.actors[0].member]);
 }
 const i=await draftInput(f,'identity',[stop()]),p=await s.prepare(i);await s.confirm(f.fixture.trip,p.authorizationId);
 await assert.rejects((await f.session('member')).execute({...i,authorizationId:p.authorizationId}),/CONFIRMATION_REQUIRED/);
 for(const role of ['summary','uninvited','revoked']) await assert.rejects((await f.session(role)).prepare(i),/FORBIDDEN|NOT_FOUND/);
 const member=await f.session('member'),mi=await draftInput(f,'participant-revoke',[stop()],'合成撤權');
 const mp=await member.prepare(mi);await member.confirm(f.fixture.trip,mp.authorizationId);
 await f.db.query('delete from trip_participants where trip_id=$1 and member_id=$2',[f.fixture.trip,f.fixture.actors[1].member]);
 const revoked=await business();await assert.rejects(member.execute({...mi,authorizationId:mp.authorizationId}),/FORBIDDEN|NOT_FOUND/);assert.deepEqual(await business(),revoked);
 await f.db.query("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'group_member')",[f.fixture.trip,f.fixture.actors[1].member]);
 await assert.rejects((await f.session('organizer','mcp')).prepare(i),/MCP_GRANT_REQUIRED/);
 await assert.rejects(s.prepare({...i,name:'changed'}),/IDEMPOTENCY_CONTENT_CONFLICT/);
});
test('double window shares one authorization and receipt; full cap refuses without writes; no-active trip stays inactive',async()=>{
 const s=await f.session(),i=await draftInput(f,'two-windows',[stop()],'合成雙視窗');
 const a=await s.prepare(i),b=await (await f.session()).prepare(i);assert.equal(a.authorizationId,b.authorizationId);
 await s.confirm(f.fixture.trip,a.authorizationId);
 const one=await s.execute({...i,authorizationId:a.authorizationId}),two=await (await f.session()).execute({...i,authorizationId:b.authorizationId});
 assert.deepEqual(one.fullReceipt,two.fullReceipt);assert.equal(two.data.replayed,true);
 await f.db.query("insert into trip_plans(trip_id,name) values($1,'合成最後名額')",[f.fixture.trip]);
 const full=await business();await assert.rejects(s.prepare(await draftInput(f,'full',[stop()],'合成額滿')),/PLAN_LIMIT/);assert.deepEqual(await business(),full);
 await f.db.query("delete from trip_plans where trip_id=$1 and name='合成最後名額'",[f.fixture.trip]);await remove(one,'undo-two-windows');
 await f.db.query('update trips set active_plan_id=null where id=$1',[f.fixture.trip]);
 const none=await applyInternal(f,await draftInput(f,'no-active',[stop()],'合成不啟用'));
 assert.equal((await f.db.query('select active_plan_id from trips where id=$1',[f.fixture.trip])).rows[0].active_plan_id,null);
 await remove(none,'undo-no-active');await f.db.query('update trips set active_plan_id=$1 where id=$2',[f.fixture.official,f.fixture.trip]);
});
test('failure after first insert rolls back draft, stops, ledger, success receipt and version',async()=>{
 const i=await draftInput(f,'insert-failure',[stop(),stop(3,'12:00','13:00')]),s=await f.session(),p=await s.prepare(i);await s.confirm(f.fixture.trip,p.authorizationId);
 await f.db.exec(`create function public.p4b3_fail_stop() returns trigger language plpgsql as $$begin if new.start_time='12:00'::time then raise exception 'SYNTHETIC_STOP_FAILURE'; end if;return new;end$$;create trigger p4b3_fail_stop before insert on trip_itinerary for each row execute function public.p4b3_fail_stop();`);
 const b=await business();await assert.rejects(s.execute({...i,authorizationId:p.authorizationId}),/SYNTHETIC_STOP_FAILURE/);assert.deepEqual(await business(),b);
 assert.equal((await f.db.query('select result from ai_ops_p4b3.confirmations where id=$1',[p.authorizationId])).rows[0].result,null);
 await f.db.exec('drop trigger p4b3_fail_stop on trip_itinerary;drop function public.p4b3_fail_stop()');
});
test('changed draft stop and active plan remain protected during undo',async()=>{
 const r=await applyInternal(f,await draftInput(f,'protected',[stop()]));
 await f.db.query("update trip_itinerary set location='合成修改' where plan_id=$1",[r.fullReceipt.draftId]);
 const u=await remove(r,'undo-protected');assert.equal(u.data.undo.undoableIds.length,0);assert.equal(u.data.undo.protectedRows.length,2);
 await f.db.query('update trips set active_plan_id=$1 where id=$2',[r.fullReceipt.draftId,f.fixture.trip]);
 const v=await remove(r,'undo-active');assert.equal(v.data.undo.undoableIds.length,0);assert.ok(v.data.undo.protectedRows.some(x=>x.reasons.includes('active_plan')));
 await f.db.query('update trips set active_plan_id=$1 where id=$2',[f.fixture.official,f.fixture.trip]);
});
test('double window and last slot: two distinct PostgreSQL backends block on parent; one commit, cap 3; replay exactly once',async(t)=>{
 if(!f.db.openPeer) {t.skip('PGlite: PG17 two-backend contention remains coordinator-only');return;}
 // The protected draft plus official plan occupy two slots.
 const s=await f.session(),a=await draftInput(f,'race-A',[stop()],'race-A'),b=await draftInput(f,'race-B',[stop()],'race-B');
 const pa=await s.prepare(a),pb=await s.prepare(b);await s.confirm(f.fixture.trip,pa.authorizationId);await s.confirm(f.fixture.trip,pb.authorizationId);
 const peers=[await f.db.openPeer(),await f.db.openPeer()];
 try {
  for(const peer of peers) {await peer.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.fixture.actors[0].user})]);await peer.exec("set role authenticated;set statement_timeout='8s'");}
  const pids=await Promise.all(peers.map(p=>p.query('select pg_backend_pid() pid')));assert.notEqual(pids[0].rows[0].pid,pids[1].rows[0].pid);
  // A second fresh trip proves simultaneous first execution and resend, before any success commits.
  const sameTrip=await freshDraftTrip(f,'並行重送'),same=await draftInput(sameTrip,'initial-resend',[{candidateId:sameTrip.fixture.lunch,day:3,start:'10:00',end:'11:00'}],'合成並行重送');
  const sp=await s.prepare(same);await s.confirm(sameTrip.fixture.trip,sp.authorizationId);
  await peers[0].exec('begin');
  const initial=await peers[0].query("select ai_ops_p4b3_draft($1,'execute',$2,$3::jsonb) r",[sameTrip.fixture.trip,sp.authorizationId,JSON.stringify(same)]);
  const samePending=peers[1].query("select ai_ops_p4b3_draft($1,'execute',$2,$3::jsonb) r",[sameTrip.fixture.trip,sp.authorizationId,JSON.stringify(same)]);
  let initialBlocked=false;
  for(let n=0;n<50;n++) {if((await f.db.query('select cardinality(pg_blocking_pids($1))>0 blocked',[pids[1].rows[0].pid])).rows[0].blocked){initialBlocked=true;break;}await new Promise(resolve=>setTimeout(resolve,20));}
  assert.equal(initialBlocked,true);await peers[0].exec('commit');const sameResult=await samePending;
  assert.deepEqual(sameResult.rows[0].r.result,initial.rows[0].r.result);assert.equal(sameResult.rows[0].r.replayed,true);
  assert.equal((await f.db.query('select count(*)::int n from app_import.batches where trip=$1 and request_id=$2',[sameTrip.fixture.trip,same.scope.requestId])).rows[0].n,1);
  assert.equal((await f.db.query('select count(*)::int n from trip_plans where trip_id=$1',[sameTrip.fixture.trip])).rows[0].n,2);
  await peers[0].exec('begin');
  const one=await peers[0].query("select ai_ops_p4b3_draft($1,'execute',$2,$3::jsonb) r",[f.fixture.trip,pa.authorizationId,JSON.stringify(a)]);
  const pending=peers[1].query("select ai_ops_p4b3_draft($1,'execute',$2,$3::jsonb) r",[f.fixture.trip,pb.authorizationId,JSON.stringify(b)]);
  // Observe the second backend waiting on the first backend's row/transaction lock.
  let blocked=false;
  for(let n=0;n<50;n++) {const r=await f.db.query('select cardinality(pg_blocking_pids($1))>0 blocked',[pids[1].rows[0].pid]);if(r.rows[0].blocked){blocked=true;break;}await new Promise(resolve=>setTimeout(resolve,20));}
  assert.equal(blocked,true);await peers[0].exec('commit');await assert.rejects(pending,/RECONFIRM_REQUIRED|PLAN_LIMIT/);
  assert.equal((await f.db.query('select count(*)::int n from trip_plans where trip_id=$1',[f.fixture.trip])).rows[0].n,3);
  await peers[0].exec('begin');
  const replayA=await peers[0].query("select ai_ops_p4b3_draft($1,'execute',$2,$3::jsonb) r",[f.fixture.trip,pa.authorizationId,JSON.stringify(a)]);
  const resend=peers[1].query("select ai_ops_p4b3_draft($1,'execute',$2,$3::jsonb) r",[f.fixture.trip,pa.authorizationId,JSON.stringify(a)]);
  blocked=false;
  for(let n=0;n<50;n++) {if((await f.db.query('select cardinality(pg_blocking_pids($1))>0 blocked',[pids[1].rows[0].pid])).rows[0].blocked){blocked=true;break;}await new Promise(resolve=>setTimeout(resolve,20));}
  assert.equal(blocked,true);await peers[0].exec('commit');const retry=await resend;
  assert.deepEqual(replayA.rows[0].r.result,one.rows[0].r.result);assert.deepEqual(retry.rows[0].r.result,one.rows[0].r.result);assert.equal(retry.rows[0].r.replayed,true);
  assert.equal((await f.db.query('select count(*)::int n from app_import.batches where trip=$1 and request_id=$2',[f.fixture.trip,a.scope.requestId])).rows[0].n,1);
  t.diagnostic('PG17_TWO_BACKENDS_BLOCKED_LAST_SLOT_AND_EXACT_REPLAY');
 }finally {await peers[0].exec('rollback');await Promise.all(peers.map(p=>p.close()));}
});
test('rollback restores exact definitions, owners/ACL and business data; prior candidate/undo behavior works',async()=>{
 const baseline=(await f.db.query('select * from ai_ops_p4b3.function_baseline order by signature')).rows,b=await business();
 await f.db.exec(await readFile(draftRollback,'utf8'));
 for(const row of baseline) {
  const actual=(await f.db.query('select pg_get_functiondef(oid) definition,pg_get_userbyid(proowner) owner,proacl acl from pg_proc where oid=$1::regprocedure',[row.signature])).rows[0];assert.deepEqual(actual,{definition:row.definition,owner:row.owner,acl:row.acl});
 }
 assert.deepEqual(await business(),b);assert.equal((await f.db.query("select to_regnamespace('ai_ops_p4b3') ns")).rows[0].ns,null);
 const i={operation:'add_candidates',scope:{tripId:f.fixture.trip,requestId:'after-rollback',expectedVersion:await (await f.session()).version(f.fixture.trip)},candidates:[{clientRef:'one',name:'合成回復後',category:'attraction'}],selectedRefs:['one']};
 const r=await applyInternal(f,i);assert.equal(r.fullReceipt.createdIds.length,1);assert.equal((await remove(r,'undo-after-rollback')).data.undo.undoableIds.length,1);
});
