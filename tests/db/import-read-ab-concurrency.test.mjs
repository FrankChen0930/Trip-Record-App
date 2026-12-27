import test from 'node:test';
import assert from 'node:assert/strict';
import { stagingDatabase } from './staging-bootstrap.mjs';
import { installReviewed } from '../../scripts/import/ab-read-run.mjs';
import { metadata, switchSQL } from '../../scripts/import/ab-read-sql.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
for(const variant of ['A','B'])test(`${variant} same preview resend creates three rows once (two PostgreSQL backends; PGlite serializes)`,async()=>{
 const db=await stagingDatabase(),trip=id(80);let peer;
 const q=async(s,a=[])=>(await db.query(s,a)).rows;
 try {
  await installReviewed(db);
  const baseline=await metadata(db);
  if(variant==='B')await db.exec(switchSQL('apply',baseline));
  await db.exec(`insert into auth.users(id,email) values('${id(1)}','concurrency@example.test');
   insert into trip_members(id,nickname,user_id,status) values('${id(11)}','合成主辦','${id(1)}','active');
   insert into groups(id,name) values('${id(70)}','合成群組');insert into group_members(group_id,member_id) values('${id(70)}','${id(11)}');
   set role authenticated;set request.jwt.claims='{"sub":"${id(1)}"}';`);
  await q("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成並行',$2,'2035-01-16','2035-01-20')",[trip,id(70)]);
  await db.exec('reset role;update app_import.state set enabled=true;');
  peer=db.openPeer?await db.openPeer():db;
  assert.deepEqual(await metadata(peer),await metadata(db));
  const auth=connection=>connection.exec(`set statement_timeout='8s';set role authenticated;set request.jwt.claims='{"sub":"${id(1)}"}';`);
  await auth(db);if(peer!==db)await auth(peer);
  const snapshot=(await q('select app_import_read($1) r',[trip]))[0].r;
  const items=Array.from({length:3},(_,n)=>({client_ref:`c${n}`,kind:'candidate',payload:{name_zh:`合成並行 ${n}`,category:'attraction'},sources:[],depends_on:[]}));
  const preview={hash:'a'.repeat(64),actorId:id(11),request:{schema_version:'1.0',request_id:'concurrent',mode:'preview',target:{type:'trip',id:trip},items},snapshot,items:[],atomic:false,confirmableRefs:items.map(i=>i.client_ref),writeNowRefs:[]};
  await q('select app_import_prepare($1,$2)',[trip,JSON.stringify(preview)]);
  const input={preview,operations:items.map(i=>({clientRef:i.client_ref,kind:i.kind,action:'add',payload:i.payload,sources:[]})),receipt:{digest:'concurrent',pending:[],warnings:[]}};
  const apply=connection=>connection.query('select app_import_apply($1,$2) r',[trip,JSON.stringify(input)]).then(r=>r.rows[0].r);
  const [a,b]=await Promise.all([apply(db),apply(peer)]);
  assert.deepEqual(a,b);assert.equal(a.createdIds.length,3);assert.deepEqual(await apply(peer),a);
  assert.equal((await q('select count(*)::int n from trip_bucket_list where trip_id=$1',[trip]))[0].n,3);
  await db.exec('reset role');
  assert.equal((await q('select count(*)::int n from app_import.batches where trip=$1',[trip]))[0].n,1);
  if(variant==='B')await db.exec(switchSQL('rollback',baseline));
  assert.deepEqual(await metadata(db),baseline);
  console.log(`IMPORT_CONCURRENCY engine=${db.openPeer?'PostgreSQL_two_backends':'PGlite_serialized'} variant=${variant}`);
 } finally {if(peer&&peer!==db)await peer.close();await db.close();}
});
for(const variant of ['A','B'])test(`${variant} prepare and apply reauthorize and reject stale snapshots`,async()=>{
 const { fixture }=await import('../../scripts/import/ab-read-fixture.mjs');
 const db=await stagingDatabase();
 try {
  await installReviewed(db);const baseline=await metadata(db);
  if(variant==='B')await db.exec(switchSQL('apply',baseline));
  const f=await fixture(db,5);
  const snapshot=await f.as(2,f.read);
  const item={client_ref:'stale',kind:'candidate',payload:{name_zh:'合成變更'},sources:[],depends_on:[]};
  const preview={hash:'c'.repeat(64),actorId:id(12),request:{schema_version:'1.0',request_id:'stale',mode:'preview',target:{type:'trip',id:f.trip},items:[item]},snapshot,items:[],atomic:false,confirmableRefs:['stale'],writeNowRefs:[]};
  const prepare=()=>f.q('select app_import_prepare($1,$2)',[f.trip,JSON.stringify(preview)]);
  const input={preview,operations:[{clientRef:'stale',kind:'candidate',action:'add',payload:item.payload,sources:[]}],receipt:{digest:'stale',pending:[],warnings:[]}};
  const apply=()=>f.q('select app_import_apply($1,$2)',[f.trip,JSON.stringify(input)]);
  await f.as(2,prepare);
  await f.q('update trips set name=name where id=$1',[f.trip]);
  await f.as(2,()=>assert.rejects(prepare(),/INVALID_PREVIEW/));
  await f.as(2,()=>assert.rejects(apply(),/PREVIEW_VERSION_CONFLICT/));
  await f.q('delete from trip_participants where trip_id=$1 and member_id=$2',[f.trip,id(12)]);
  await f.as(2,()=>assert.rejects(prepare(),/IMPORT_FORBIDDEN/));
  await f.as(2,()=>assert.rejects(apply(),/IMPORT_FORBIDDEN/));
  assert.equal((await f.q('select count(*)::int n from app_import.batches'))[0].n,0);
  assert.equal((await f.q('select count(*)::int n from trip_bucket_list where trip_id=$1',[f.trip]))[0].n,5);
  if(variant==='B')await db.exec(switchSQL('rollback',baseline));
  assert.deepEqual(await metadata(db),baseline);
 } finally {await db.close();}
});
