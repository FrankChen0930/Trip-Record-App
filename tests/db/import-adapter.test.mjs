import { applyReviewed, proveReviewed } from './reviewed-sql.mjs';
import { createHash } from 'node:crypto';
import { ImportService } from '../../lib/import/service.ts';
import { SupabaseImportRepository, SupabaseImportAuthorizer } from '../../lib/import/supabase.ts';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stagingDatabase } from './staging-bootstrap.mjs';
import { loadLayer, fileSql } from '../../scripts/staging/common.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db; const trip=id(80);
const q=async(s,a=[]) => (await db.query(s,a)).rows;
async function as(n,fn,role='authenticated') {await db.exec(`set role ${role}`);await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:n?id(n):null})]);try{return await fn();}finally{await db.exec('reset role');}}
const rpc=async(name,args)=> (await q(`select ${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) r`,args))[0].r;
const item=(ref,kind='note',payload={title:ref,text:'合成內容'})=>({client_ref:ref,kind,payload,sources:[],depends_on:[]});
async function prepare(requestId,items,chosen=items.map(i=>i.client_ref)) {
 const snapshot=await rpc('app_import_read',[trip]);
 const p={hash:createHash('sha256').update(JSON.stringify([requestId,snapshot,items,chosen])).digest('hex'),actorId:(await rpc('app_import_access',[trip])).actorMemberId,request:{schema_version:'1.0',request_id:requestId,target:{type:'trip',id:trip},mode:'preview',items},snapshot,items:[],atomic:false,confirmableRefs:chosen,writeNowRefs:[]};
 await rpc('app_import_prepare',[trip,JSON.stringify(p)]);
 return {preview:p,operations:items.filter(i=>chosen.includes(i.client_ref)).map(i=>({clientRef:i.client_ref,kind:i.kind,action:'add',payload:i.payload,sources:i.sources})),receipt:{digest:requestId,at:'2026-12-26T00:00:00Z',counts:{NEW:items.length},pending:[],warnings:[]}};
}
const apply=input=>rpc('app_import_apply',[trip,JSON.stringify(input)]);
before(async()=>{
 db=await stagingDatabase();const files=(await loadLayer('upgrade')).files,adapterAt=files.findIndex(f=>f.path.endsWith('phase3/20261226000500_import_adapter.sql'));for(const f of files.slice(0,adapterAt)) await db.exec(await fileSql(f));
 for(let n=1;n<=3;n++) {await q('insert into auth.users(id,email) values($1,$2)',[id(n),`import-${n}@example.test`]);await q("insert into trip_members(id,nickname,user_id,status) values($1,$2,$3,'active')",[id(n+10),'合成旅伴',id(n)]);}
 await db.exec(`insert into groups(id,name) values('${id(70)}','合成群組');insert into group_members(group_id,member_id) values('${id(70)}','${id(11)}');`);
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成匯入旅程',$2,'2027-01-16','2027-01-20')",[trip,id(70)]));
 await q("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'cross_group')",[trip,id(12)]);
 await q("insert into trip_bucket_list(id,trip_id,title,category,place_id) values($1,$2,'合成舊候選','attraction','legacy-google')",[id(90),trip]);
 await db.exec(await readFile('supabase/phase3/20261226000500_import_adapter.sql','utf8'));
 for(const f of files.slice(adapterAt+1)) await db.exec(await fileSql(f));
 await applyReviewed(db);
});
after(async()=>db?.close());
test('installation defaults disabled; every RPC denies; anon cannot execute',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{for(const [name,args] of [['app_import_access',[trip]],['app_import_read',[trip]],['app_import_history',[trip]],['app_import_prepare',[trip,'{}']],['app_import_apply',[trip,'{}']],['app_import_undo',[trip,id(99)]]]) await assert.rejects(rpc(name,args),/IMPORT_FORBIDDEN/);});
 await as(null,()=>assert.rejects(rpc('app_import_read',[trip]),/permission denied/),'anon');
 await db.exec('update app_import.state set enabled=true');
});
test('snapshot, transactional apply, persistent receipt and replay/content conflict',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 const a=await prepare('first',[item('one')]);const [receipt,retry]=await Promise.all([apply(a),apply(a)]);assert.deepEqual(retry,receipt);assert.equal(receipt.createdIds.length,1);assert.deepEqual(await apply(a),receipt);
 const changed=structuredClone(a);changed.preview.request.items[0].payload.text='different';await assert.rejects(apply(changed),/IDEMPOTENCY_CONTENT_CONFLICT/);
 assert.ok((await rpc('app_import_history',[trip])).some(r=>r.batchId===receipt.batchId));
 const bad=await prepare('atomic',[item('good'),item('bad','budget',{category:'food'})]);await assert.rejects(apply(bad),/UNSUPPORTED_OPERATION/);
 assert.equal((await q("select * from trip_memos where title='good'")).length,0);
 });
});
test('candidate source RLS, direct delete guard, edited rows protected, repeated undo no-op',async()=>{
 await proveReviewed(db);
 let receipt;
 await as(1,async()=>{
 const i=item('candidate','candidate',{name_zh:'合成候選',map_ids:{google:'synthetic-place'},lat:0,reservation_required:false});
 i.sources=[{platform:'official',visibility:'personal',field:'address',obtained_on:'2026-12-26',url:'https://example.test/private'}];
 const a=await prepare('candidate',[i]);receipt=await apply(a);
 assert.equal((await q('select * from import_sources where batch_id=$1',[receipt.batchId])).length,1);
 await assert.rejects(q('delete from trip_bucket_list where id=$1',[receipt.createdIds[0]]),/permission denied/);
 });
 await as(2,async()=>assert.deepEqual(await q('select * from import_sources where batch_id=$1',[receipt.batchId]),[]));
 await as(1,async()=>{
 const u=await rpc('app_import_undo',[trip,receipt.batchId]);assert.deepEqual(u.undoableIds,receipt.createdIds);assert.deepEqual((await rpc('app_import_undo',[trip,receipt.batchId])).noopIds,receipt.createdIds);
 const a=await prepare('edit',[item('edited')]);const r=await apply(a);await q("update trip_memos set content='人工修改' where id=$1",[r.createdIds[0]]);
 assert.equal((await rpc('app_import_undo',[trip,r.batchId])).protectedRows[0].reasons[0],'edited_later');
 });
});

function service() {
 const client={rpc:async(name,args)=>{try{return {data:await rpc(name,Object.values(args).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v)),error:null};}catch(e){return {data:null,error:{message:e.message}};}}};
 const target={type:'trip',id:trip};
 return new ImportService(new SupabaseImportRepository(client,target),new SupabaseImportAuthorizer(client,id(11)),{now:()=> '2026-12-26T00:00:00Z'},{next:()=>id(999)});
}
const actor={id:id(11)};
const request=(request_id,items)=>({schema_version:'1.0',request_id,mode:'direct',target:{type:'trip',id:trip},items});
async function preview(service,request) {
 const p=await service.preview(actor,JSON.stringify(request));await rpc('app_import_prepare',[trip,JSON.stringify(p)]);return p;
}
test('real ImportService unknown legacy blanks require confirmation, known NULL fills; clears/zero/false/N/A conflict',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 const s=service(),r=request('legacy-fill',[item('fill','candidate',{name_zh:'合成舊候選',map_ids:{google:'legacy-google'},address:'合成地址'})]);
 const p=await preview(s,r);assert.equal(p.items[0].classification,'REQUIRES_CONFIRMATION');assert.deepEqual(p.writeNowRefs,[]);
 const noWrite=await s.apply(actor,p,[]);assert.equal(noWrite.updatedIds.length,0);
 const filled=await s.apply(actor,p,['fill'],p.hash);assert.deepEqual(filled.updatedIds,[id(90)]);
 const undone=await s.undo(actor,r,filled.batchId);assert.deepEqual(undone.undoableIds,[id(90)]);
 let row=(await q('select address,import_field_state from trip_bucket_list where id=$1',[id(90)]))[0];assert.equal(row.address,null);assert.equal(row.import_field_state.address,undefined);
 await q("update trip_bucket_list set address='人工地址',lat=0 where id=$1",[id(90)]);
 await q('update trip_bucket_list set address=null where id=$1',[id(90)]);
 row=(await q('select import_field_state from trip_bucket_list where id=$1',[id(90)]))[0];assert.equal(row.import_field_state.address,'cleared');
 for(const payload of [{address:'不可回填'},{lat:2}]) {
  const p=await s.preview(actor,JSON.stringify(request('cleared-'+Object.keys(payload)[0],[item('x','candidate',{name_zh:'合成舊候選',map_ids:{google:'legacy-google'},...payload})])));assert.equal(p.items[0].classification,'CONFLICT');assert.deepEqual(p.confirmableRefs,[]);
 }
 const added=await preview(s,request('known-null',[item('new','candidate',{name_zh:'合成空欄',map_ids:{google:'known'},reservation_required:false,hours:'N/A',lat:0})]));await s.apply(actor,added,['new'],added.hash);
 for(const payload of [{reservation_required:true},{hours:'10:00'},{lat:1}]) {
  const p=await s.preview(actor,JSON.stringify(request('protect-'+Object.keys(payload)[0],[item('x','candidate',{name_zh:'合成空欄',map_ids:{google:'known'},...payload})])));assert.equal(p.items[0].classification,'CONFLICT');
 }
 const fill=await preview(s,request('known-fill',[item('x','place',{name_zh:'合成空欄',map_ids:{google:'known'},address:'合成新增地址'})]));assert.equal(fill.items[0].classification,'FILL_BLANKS');
 const receipt=await s.apply(actor,fill,['x'],fill.hash);assert.equal(receipt.updatedIds.length,1);assert.equal(receipt.createdIds.length,0);
 await assert.rejects(q("update trip_bucket_list set import_field_state='{}' where id=$1",[id(90)]),/permission denied|IMPORT_METADATA_READ_ONLY/);
 });
});
test('NULL identity fill undo restores mapped place ID and metadata; money unit survives legacy price mapping',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 const s=service(),r=request('identity-base',[item('base','candidate',{name_zh:'合成官方分店',official_branch_id:'official-restore',estimated_cost:{amount_minor:'0',currency:'TWD',unit:'person'}})]);
 const p=await preview(s,r),base=await s.apply(actor,p,['base'],p.hash);
 const fillRequest=request('identity-fill',[item('fill','candidate',{name_zh:'合成官方分店',official_branch_id:'official-restore',map_ids:{google:'synthetic-restore'}})]);
 const f=await preview(s,fillRequest);assert.equal(f.items[0].classification,'FILL_BLANKS');
 const receipt=await s.apply(actor,f,['fill'],f.hash);assert.deepEqual(receipt.updatedIds,base.createdIds);
 assert.equal((await q('select place_id from trip_bucket_list where id=$1',[base.createdIds[0]]))[0].place_id,'synthetic-restore');
 await s.undo(actor,fillRequest,receipt.batchId);
 const restored=(await q('select place_id,import_data,import_field_state from trip_bucket_list where id=$1',[base.createdIds[0]]))[0];assert.equal(restored.place_id,null);assert.equal(restored.import_data.map_ids,undefined);assert.equal(restored.import_field_state.map_ids,'missing');
 const snapshot=await rpc('app_import_read',[trip]);const c=snapshot.places.find(x=>x.id===base.createdIds[0]);assert.equal(c.fields.estimated_cost.value.unit,'person');assert.equal(c.fields.estimated_cost.value.amount_minor,'0');
 });
});
test('partial commits persist per ref and later confirmation adds only pending; fresh repository reads receipts',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 const s=service(),r=request('partial-service',[item('a'),item('b')]);const p=await preview(s,r);
 const first=await s.apply(actor,p,['a'],p.hash);assert.equal(first.createdIds.length,1);assert.equal(first.pending.length,1);
 assert.deepEqual(await s.apply(actor,p,['a','b'],p.hash),first);
 const next=await preview(s,r);assert.deepEqual(next.confirmableRefs,['b']);
 const second=await s.apply(actor,next,['b'],next.hash);assert.equal(second.batchId,first.batchId);assert.equal(second.createdIds.length,2);assert.equal(second.pending.length,0);
 assert.ok((await service().history(actor,r)).some(x=>x.batchId===second.batchId));
 });
});
test('itinerary is only a non-active draft; plan limit and foreign/active plan IDs fail atomically',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 const s=service();const formal=(await rpc('app_pretrip_write',[trip,'create_plan',JSON.stringify({name:'正式 A'}),(await q('select version from trips where id=$1',[trip]))[0].version])).id;
 const r=request('draft-itinerary',[item('stop','itinerary',{date:'2027-01-17',name:'合成草稿站'})]);const p=await preview(s,r);const receipt=await s.apply(actor,p,['stop'],p.hash);
 const rows=await q('select * from app_pretrip_items($1)',[trip]);const stop=rows.find(x=>x.id===receipt.committed.stop);assert.notEqual(stop.plan_id,formal);assert.equal(stop.day,2);
 assert.equal((await q('select active_plan_id from trips where id=$1',[trip]))[0].active_plan_id,formal);
 assert.equal((await q('select * from app_formal_itinerary($1)',[trip])).length,0);
 for(const plan_id of [formal,id(999)]) {
  const x=await s.preview(actor,JSON.stringify(request('bad-plan-'+plan_id,[item('x','itinerary',{date:'2027-01-17',plan_id})])));assert.equal(x.items[0].classification,'REJECTED');
 }
 const third=await preview(s,request('third-plan',[item('plan','plan_draft',{name:'第三方案',description:'合成說明'})]));const thirdReceipt=await s.apply(actor,third,['plan'],third.hash);
 const fourth=await preview(s,request('fourth-plan',[item('plan','plan_draft',{name:'第四方案'})]));await assert.rejects(s.apply(actor,fourth,['plan'],fourth.hash),/PLAN_LIMIT/);
 assert.equal((await q('select * from trip_plans where trip_id=$1',[trip])).length,3);
 assert.equal((await s.undo(actor,r,receipt.batchId)).protectedRows.length,0);
 assert.equal((await s.undo(actor,request('third-plan',[]),thirdReceipt.batchId)).undoableIds.length,1);
 });
});
test('undo protects voted/listed/privately noted/placed candidates and edited draft children',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 const a=await prepare('protected-candidates',Array.from({length:4},(_,i)=>item('c'+i,'candidate',{name_zh:'合成保護'+i})));const r=await apply(a);
 const ids=r.createdIds;
 await rpc('app_pretrip_write',[trip,'vote',JSON.stringify({candidateId:ids[0],preference:3}),(await q('select version from trips where id=$1',[trip]))[0].version]);
 const list=(await rpc('app_pretrip_write',[trip,'create_list',JSON.stringify({name:'合成保護清單'}),(await q('select version from trips where id=$1',[trip]))[0].version])).id;
 await rpc('app_pretrip_write',[trip,'list_add',JSON.stringify({candidateId:ids[1],listId:list}),(await q('select version from trips where id=$1',[trip]))[0].version]);
 // Other person's private note is inserted as a fixture, never revealed to the caller.
 await db.exec('reset role');await q('insert into candidate_private_notes(trip_id,candidate_id,member_id,note) values($1,$2,$3,$4)',[trip,ids[2],id(12),'合成私人註記']);await db.exec('set role authenticated');
 await rpc('app_pretrip_write',[trip,'place',JSON.stringify({candidateId:ids[3],day:1}),(await q('select version from trips where id=$1',[trip]))[0].version]);
 const undo=await rpc('app_import_undo',[trip,r.batchId]);assert.equal(undo.undoableIds.length,0);assert.equal(undo.protectedRows.length,4);
 assert.deepEqual(undo.protectedRows.flatMap(x=>x.reasons).sort(),['listed','placed','private_notes_by_others','voted'].sort());
 });
});
test('undo removes a candidate whose only placement is in the recycle bin; that activity stays restorable',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 const version=async()=>(await q('select version from trips where id=$1',[trip]))[0].version;
 const a=await prepare('deleted-placement',[item('gone','candidate',{name_zh:'合成已移除安排'})]);const r=await apply(a);
 const placed=(await rpc('app_pretrip_write',[trip,'place',JSON.stringify({candidateId:r.createdIds[0],day:1}),await version()])).id;
 await rpc('app_recycle_write',['itinerary',placed,'delete',await version()]);
 assert.deepEqual((await rpc('app_import_undo',[trip,r.batchId])).undoableIds,r.createdIds);
 await rpc('app_recycle_write',['itinerary',placed,'restore',await version()]);
 const row=(await q('select location,candidate_id from trip_itinerary where id=$1',[placed]))[0];assert.deepEqual(row,{location:'合成已移除安排',candidate_id:null});
 await rpc('app_recycle_write',['itinerary',placed,'delete',await version()]);
 });
});
test('undo keeps a candidate its importer annotated later; a cleared note no longer blocks',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 const version=async()=>(await q('select version from trips where id=$1',[trip]))[0].version;
 const note=async(cid,text)=>rpc('app_pretrip_write',[trip,'private_note',JSON.stringify({candidateId:cid,privateNote:text}),await version()]);
 const r=await apply(await prepare('own-note',[item('mine','candidate',{name_zh:'合成後來註記'})]));const cid=r.createdIds[0];
 await note(cid,'合成我的私人想法');
 const undo=await rpc('app_import_undo',[trip,r.batchId]);assert.deepEqual(undo.undoableIds,[]);assert.deepEqual(undo.protectedRows,[{id:cid,reasons:['own_private_note']}]);
 assert.equal((await q('select note from candidate_private_notes where candidate_id=$1',[cid]))[0].note,'合成我的私人想法');
 await note(cid,'');assert.deepEqual((await rpc('app_import_undo',[trip,r.batchId])).undoableIds,[cid]);
 });
});
test('filling a price adopts its currency; undo restores it; snapshots report the candidate currency',async()=>{
 await proveReviewed(db);
 await q("insert into trip_bucket_list(id,trip_id,title,category,place_id,price,price_currency) values($1,$3,'合成外幣空價','attraction','fx-blank',null,'JPY'),($2,$3,'合成外幣有價','attraction','fx-priced',800,'JPY')",[id(96),id(97),trip]);
 const base=(await q('select base_currency from trips where id=$1',[trip]))[0].base_currency;
 const cost={currency:base,amount_minor:'10000',unit:'person'};
 await as(1,async()=>{
 const row=async()=>(await q('select price::float8 price,price_currency from trip_bucket_list where id=$1',[id(96)]))[0];
 const priced=(await rpc('app_import_read',[trip])).places.find(p=>p.id===id(97)).fields.estimated_cost.value;
 assert.equal(priced.currency,'JPY');assert.equal(priced.amount_minor,'800');
 const a=await prepare('fx-fill',[item('fx','candidate',{name_zh:'合成外幣空價',map_ids:{google:'fx-blank'},estimated_cost:cost})]);
 Object.assign(a.operations[0],{action:'fill',targetId:id(96),payload:{estimated_cost:cost}});
 const r=await apply(a);
 assert.deepEqual(await row(),{price:10000/(['KRW','JPY'].includes(base)?1:100),price_currency:base});
 assert.deepEqual((await rpc('app_import_undo',[trip,r.batchId])).undoableIds,[id(96)]);
 assert.deepEqual(await row(),{price:null,price_currency:'JPY'});
 });
 await db.exec(`delete from trip_bucket_list where id in ('${id(96)}','${id(97)}')`);
});
test('bundled preview reuses complete actor history and returns the unchanged real snapshot without writes',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 const before=await rpc('app_import_read',[trip]),history=await rpc('app_import_history',[trip]);
 const s=service(),r=request('bundled-preview',[item('bundled')]);
 const result=await s.previewWithHistory(actor,JSON.stringify(r));
 assert.deepEqual(result.history,history);
 assert.deepEqual(result.preview.snapshot,before);
 assert.deepEqual(await rpc('app_import_read',[trip]),before);
 assert.deepEqual(await rpc('app_import_history',[trip]),history);
 });
});
test('kill switch/global disable/maintenance/legacy/archived/inactive deny even replay/history/undo',async()=>{
 await proveReviewed(db);
 let a,r;await as(1,async()=>{a=await prepare('gate-replay',[item('gate')]);r=await apply(a);});
 const probes=()=>as(1,async()=>{for(const [name,args] of [['app_import_read',[trip]],['app_import_access',[trip]],['app_import_history',[trip]],['app_import_apply',[trip,JSON.stringify(a)]],['app_import_undo',[trip,r.batchId]],['app_import_preview',[trip,a.preview.hash]],['app_import_prepare',[trip,JSON.stringify(a.preview)]]])await assert.rejects(rpc(name,args),/IMPORT_FORBIDDEN/);});
 for(const [off,on] of [
 ['update app_import.state set enabled=false','update app_import.state set enabled=true'],
 ['update app_phase1.state set active=false','update app_phase1.state set active=true'],
 ["update trips set legacy_eligible=true where id='"+trip+"'","update trips set legacy_eligible=false where id='"+trip+"'"],
 ["update trips set lifecycle='archived',manual_lifecycle='archived' where id='"+trip+"'","update trips set lifecycle='planning',manual_lifecycle=null where id='"+trip+"'"],
 ["update trip_members set status='suspended' where id='"+id(11)+"'","update trip_members set status='active' where id='"+id(11)+"'"],
 ['create policy phase1_maintenance_lock on trips as restrictive for all to authenticated using(false) with check(false)','drop policy phase1_maintenance_lock on trips']
 ]){await db.exec(off);try{await probes();}finally{await db.exec(on);}}
 const writer=(await q("select rolsuper,rolbypassrls,rolcanlogin from pg_roles where rolname='app_import_adapter'"))[0];assert.deepEqual(writer,{rolsuper:false,rolbypassrls:false,rolcanlogin:false});
});

test('persist guide/checklist payloads and per-item sources; source RLS never exposes another author personal sources',async()=>{
 await proveReviewed(db);
 let r;
 await as(1,async()=>{
  const guide=item('guide','guide',{title:'合成指南',text:'指南內文',url:'https://example.test/guide'}),check=item('check','checklist',{title:'合成檢查',done:false});
  guide.sources=[{platform:'official',visibility:'trip',field:'text',obtained_on:'2026-12-26'},{platform:'manual',visibility:'group',field:'url',obtained_on:'2026-12-26'}];
  check.sources=[{platform:'manual',visibility:'personal',field:'title',obtained_on:'2026-12-26'}];
  const a=await prepare('guide-check',[guide,check]);r=await apply(a);assert.equal(r.sources.length,2);assert.equal((await q('select * from import_sources where batch_id=$1',[r.batchId])).length,3);
  const memos=await q('select * from trip_memos where id=any($1::uuid[])',[r.createdIds]);assert.equal(memos.length,2);assert.ok(memos.some(m=>m.import_data.url==='https://example.test/guide'));assert.ok(memos.some(m=>m.import_data.done===false));
 });
 await as(2,async()=>{
  const visible=await q('select source from import_sources where batch_id=$1',[r.batchId]);assert.equal(visible.length,1);assert.equal(visible[0].source.visibility,'trip');
  assert.ok(!(await rpc('app_import_history',[trip])).some(x=>x.batchId===r.batchId));
  await assert.rejects(rpc('app_import_undo',[trip,r.batchId]),/BATCH_FORBIDDEN/);
 });
 await as(1,async()=>{
  await assert.rejects(q('update import_sources set author=$1 where batch_id=$2',[id(2),r.batchId]),e=>e.code==='42501');
  await assert.rejects(q('update app_import.state set enabled=false'),e=>e.code==='42501');
  await assert.rejects(q('select * from app_import.batches'),e=>e.code==='42501');
 });
});
test('reverse dependency order maps place onto one trip candidate; edited child protects candidate and draft parent',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
  const s=service(),place=item('place','place',{name_zh:'合成反向相依'}),alias={...item('alias','candidate',{place_ref:'place'}),depends_on:['place'],intent:'must'},stop={...item('stop','itinerary',{name:'合成相依站',date:'2027-01-18',place_ref:'alias'}),depends_on:['alias']};
  const r=request('reverse-dependencies',[stop,alias,place]);const p=await preview(s,r);const receipt=await s.apply(actor,p,['place','alias','stop'],p.hash);
  assert.equal(receipt.committed.alias,receipt.committed.place);assert.equal(receipt.createdIds.length,3);assert.equal(receipt.updatedIds.length,0);
  const candidate=(await q('select * from trip_bucket_list where id=$1',[receipt.committed.place]))[0];assert.equal(candidate.intent,'must');
  await db.exec('reset role');await q("update trip_itinerary set note='合成後續工作' where id=$1",[receipt.committed.stop]);await db.exec('set role authenticated');
  const undo=await s.undo(actor,r,receipt.batchId);assert.equal(undo.undoableIds.length,0);assert.equal(undo.protectedRows.length,3);
  assert.ok(undo.protectedRows.some(x=>x.reasons.includes('edited_later')));assert.ok(undo.protectedRows.some(x=>x.reasons.includes('placed')));assert.ok(undo.protectedRows.some(x=>x.reasons.includes('referenced_plan')));
 });
});
test('record versions detect edit-and-restore; unregistered/mutated plan and foreign fill refuse',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
  const a=await prepare('aba-preview',[item('aba')]);const memo=(await q('select * from trip_memos limit 1'))[0];
  await q("update trip_memos set content='合成暫改' where id=$1",[memo.id]);await q('update trip_memos set content=$1 where id=$2',[memo.content,memo.id]);
  await assert.rejects(apply(a),/PREVIEW_VERSION_CONFLICT/);
  const b=await prepare('mutated-plan',[item('mutated')]);b.preview.hash='f'.repeat(64);await assert.rejects(apply(b),/INVALID_PREVIEW/);
  const c=await prepare('foreign-fill',[item('fill','candidate',{name_zh:'合成外地',map_ids:{google:'foreign'}})]);c.operations[0]={...c.operations[0],action:'fill',targetId:id(999),payload:{address:'外地'}};await assert.rejects(apply(c),/CANDIDATE_NOT_FOUND/);
  const atomic=await prepare('atomic-partial',[item('aa'),item('bb')],['aa']);atomic.preview.atomic=true;atomic.preview.hash='a'.repeat(64);await rpc('app_import_prepare',[trip,JSON.stringify(atomic.preview)]);await assert.rejects(apply(atomic),/ATOMIC_UNRESOLVED/);
 });
});
test('stale snapshot, outsider, foreign trip and revoked member fail closed',async()=>{
 await proveReviewed(db);
 let a;
 await as(1,async()=>{a=await prepare('stale',[item('stale')]);await q("update trips set name=name where id=$1",[trip]);await assert.rejects(apply(a),/PREVIEW_VERSION_CONFLICT/);await assert.rejects(rpc('app_import_read',[id(999)]),/IMPORT_FORBIDDEN/);});
 await as(3,()=>assert.rejects(rpc('app_import_read',[trip]),/IMPORT_FORBIDDEN/));
 let pending,receipt;
 await as(2,async()=>{receipt=await apply(await prepare('actor-two',[item('actor-two')]));pending=await prepare('revoked-midway',[item('revoked-midway')]);});
 await q('delete from trip_participants where trip_id=$1 and member_id=$2',[trip,id(12)]);
 await as(2,async()=>{await assert.rejects(rpc('app_import_history',[trip]),/IMPORT_FORBIDDEN/);await assert.rejects(apply(pending),/IMPORT_FORBIDDEN/);await assert.rejects(rpc('app_import_undo',[trip,receipt.batchId]),/IMPORT_FORBIDDEN/);});
});

test('rollback closes every entry point and preserves business rows, field state, sources and receipts',async()=>{
 await proveReviewed(db);
 const counts=async()=>[...(await q('select count(*)::int n from trip_memos')),...(await q('select count(*)::int n from app_import.batches')),...(await q('select count(*)::int n from import_sources'))];
 const before=await counts();await db.exec(await readFile('supabase/phase3/20261226000500_import_adapter.rollback.sql','utf8'));assert.deepEqual(await counts(),before);
 await as(1,async()=>{await assert.rejects(rpc('app_import_read',[trip]),e=>e.code==='42501');await assert.rejects(rpc('app_import_history',[trip]),e=>e.code==='42501');await assert.rejects(rpc('app_apply_import',[trip,'old','[]']),e=>e.code==='42501');});
});
