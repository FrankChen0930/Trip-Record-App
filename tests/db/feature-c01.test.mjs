import { proveReviewed } from './reviewed-sql.mjs';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {usageSourcesFixture,id} from './usage-sources-fixture.mjs';
let db,q,as,trip,candidate,personalBatch,baseInput;
const path='supabase/phase4/20261226000700_import_source_claims';
const rpc=async(name,args)=>(await q(`select ${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) r`,args))[0].r;
const read=()=>rpc('app_candidate_source_claims',[trip,candidate]);
const source=(visibility='trip')=>({platform:'official',field:'name_zh',title:`合成${visibility}來源`,visibility,obtained_on:'2026-01-01',last_verified_on:'2026-01-01',checked_on:'2026-12-26',status:'unconfirmed'});
async function prepare(requestId,name,visibility='trip',fill=false){
 const item={client_ref:'candidate',kind:'candidate',payload:{name_zh:name,map_ids:{google:'synthetic-map'}},sources:[source(visibility)],depends_on:[]};
 const snapshot=await rpc('app_import_read',[trip]);
 const p={hash:createHash('sha256').update(JSON.stringify([requestId,snapshot,item])).digest('hex'),actorId:id(11),request:{schema_version:'1.0',request_id:requestId,target:{type:'trip',id:trip},mode:'preview',items:[item]},snapshot,items:[],atomic:false,confirmableRefs:['candidate'],writeNowRefs:[]};
 await rpc('app_import_prepare',[trip,JSON.stringify(p)]);
 return {preview:p,operations:[{clientRef:'candidate',kind:'candidate',action:fill?'fill':'add',...(fill?{targetId:candidate}:{}),payload:fill?{}:item.payload,sources:item.sources}],receipt:{digest:requestId,pending:[],warnings:[]}};
}
const apply=input=>rpc('app_import_apply',[trip,JSON.stringify(input)]);
before(async()=>{({db,q,as,trip}=await usageSourcesFixture('c01'));});
after(async()=>db?.close());
test('C01 applied source claims derive exact request values and adopted value; replay stays idempotent',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 baseInput=await prepare('base','舊採用值');const r=await apply(baseInput);candidate=r.createdIds[0];
 const rows=await read();assert.equal(rows.length,1);assert.equal(rows[0].claimedValue,'舊採用值');assert.equal(rows[0].adoptedValue,'舊採用值');assert.equal(rows[0].recorded,true);
 assert.deepEqual(await apply(baseInput),r);assert.equal((await read()).length,1);
 await q("update trip_bucket_list set title='新採用值' where id=$1",[candidate]);
 personalBatch=(await apply(await prepare('private','新採用值','personal',true))).batchId;
 assert.deepEqual((await read()).map(r=>r.claimedValue).sort(),['新採用值','舊採用值'].sort());
 assert.ok((await read()).every(r=>r.adoptedValue==='新採用值'));
 });
});
test('C01 another member cannot see private source, value, existence or private-only conflict; outsider/anon denied',async()=>{
 await proveReviewed(db);
 await as(2,async()=>{const rows=await read();assert.equal(rows.length,1);assert.equal(rows[0].claimedValue,'舊採用值');assert.ok(!JSON.stringify(rows).includes('personal'));assert.equal((await q('select * from import_sources where target_id=$1',[candidate])).length,1);});
 await as(3,()=>assert.rejects(read(),/FORBIDDEN/));
 await as(null,()=>assert.rejects(read(),/permission denied/),'anon');
});
test('C01 rejected conflicts preserve adopted value and create no sources or batch; dates never refreshed',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 const before=await read();await assert.rejects(apply(await prepare('rejected','未套用衝突值','trip',true)),/FIELD_CONFLICT/);
 assert.deepEqual(await read(),before);assert.ok(before.every(r=>r.source.last_verified_on==='2026-01-01'));
 });
 assert.equal((await q("select count(*)::int n from app_import.batches where request_id='rejected'"))[0].n,0);
});
test('C01 real undo removes its claims and replay does not resurrect them; unknown ledger stays unrecorded',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 const u=await rpc('app_import_undo',[trip,personalBatch]);assert.deepEqual(u.undoableIds,[candidate]);assert.equal((await read()).length,1);
 assert.deepEqual((await rpc('app_import_undo',[trip,personalBatch])).noopIds,[candidate]);
 });
 await q('insert into import_sources(trip_id,batch_id,client_ref,target_id,author,source) values($1,$2,$3,$4,$5,$6)',[trip,id(999),'missing-ledger',candidate,id(1),JSON.stringify({...source(),field:'hours'})]);
 await as(1,async()=>{const unknown=(await read()).find(r=>r.source.field==='hours');assert.equal(unknown.recorded,false);assert.equal(unknown.claimedValue,null);});
});
test('C01 recycled candidates and direct source reads stay hidden; rollback and forward replay fail closed',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 const v=(await q('select version from trips where id=$1',[trip]))[0].version;
 await rpc('app_recycle_write',['candidate',candidate,'delete',v]);assert.deepEqual(await read(),[]);assert.deepEqual(await q('select * from import_sources where target_id=$1',[candidate]),[]);
 });
 await as(2,async()=>assert.deepEqual(await read(),[]));
 const migration=await readFile(`${path}.sql`,'utf8');await db.exec(migration);await db.exec(migration);
 await db.exec(await readFile(`${path}.rollback.sql`,'utf8'));await as(1,()=>assert.rejects(read(),/permission denied/));
 await db.exec(migration);await as(1,async()=>assert.deepEqual(await read(),[]));
 assert.equal((await q("select has_function_privilege('anon','app_candidate_source_claims(uuid,uuid)','EXECUTE') ok"))[0].ok,false);
});
