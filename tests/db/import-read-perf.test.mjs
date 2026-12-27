import { proveReviewed } from './reviewed-sql.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stagingDatabase } from './staging-bootstrap.mjs';
import { loadLayer, fileSql } from '../../scripts/staging/common.mjs';
import { functionSnapshotSQL, assertPrivileges, perfManifest, perfTransaction } from '../../scripts/local/perf-sql.mjs';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
test('opt-in read retains RLS, actor records and exact metadata through rollback/reapply',async()=>{
 const db=await stagingDatabase();
 const q=async(s,a=[])=>(await db.query(s,a)).rows;
 const as=async(n,fn)=>{
  await db.exec('set role authenticated');await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(n)})]);
  try{return await fn();}finally{await db.exec('reset role');}
 };
 const read=()=>q('select app_import_read($1) result',[id(80)]).then(r=>r[0].result);
 const meta=()=>q(functionSnapshotSQL).then(r=>r[0].jsonb_agg);
 try {
  for(const f of (await loadLayer('upgrade')).files) await db.exec(await fileSql(f));
  const m=perfManifest();
  const apply=await readFile(m.apply.path,'utf8'),rollback=await readFile(m.rollback.path,'utf8');
  for(let n=1;n<=4;n++) {
   await q('insert into auth.users(id,email) values($1,$2)',[id(n),`read-perf-${n}@example.test`]);
   await q("insert into trip_members(id,nickname,user_id,status) values($1,'合成旅伴',$2,'active')",[id(n+10),id(n)]);
  }
  await q("insert into groups(id,name) values($1,'合成群組')",[id(70)]);
  await q('insert into group_members(group_id,member_id) values($1,$2),($1,$3)',[id(70),id(11),id(13)]);
  await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date,visibility,base_currency) values($1,'合成測試',$2,'2035-01-01','2035-01-03','group_shared','TWD')",[id(80),id(70)]));
  await q("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'cross_group')",[id(80),id(12)]);
  await db.exec('update app_import.state set enabled=true');
  for(let n=0;n<8;n++) await q(`insert into trip_bucket_list(id,trip_id,title,category,price,price_currency,import_data)
   values($1,$2,$3,'food',$4,$5,$6::jsonb)`,[id(100+n),id(80),`合成 ${n}`,n===0?null:n===1?0:12.34,[null,'KRW','JPY','TWD'][n%4],JSON.stringify({name_local:'합성',reservation_required:false,tags:['合成']})]);
  await q("insert into trip_memos(id,trip_id,title,content) values($1,$2,'合成筆記','合成內容')",[id(90),id(80)]);
  for(const n of [1,2]) {
   await q(`insert into app_import.batches(id,actor,trip,request_id,content,receipt) values($1,$2,$3,$4,$5::jsonb,'{}')`,[id(200+n),id(n),id(80),`actor-${n}`,JSON.stringify({items:[{client_ref:`note-${n}`,kind:'note',payload:{title:'合成筆記'},sources:[{title:`私人來源 ${n}`,visibility:'personal'}]}]})]);
   await q("insert into app_import.changes(batch,ref,kind,target,written_row) select $1,$2,'note',id,to_jsonb(m) from trip_memos m where id=$3",[id(200+n),`note-${n}`,id(90)]);
  }
  // A future restrictive row policy must still take effect. This catches bypass-RLS proposals.
  await db.exec(`create policy perf_private_fence on trip_bucket_list as restrictive for select to app_import_adapter using(title<>'合成 7')`);
  await db.exec(`begin; insert into app_recycle.capabilities values(txid_current(),'trip_bucket_list','${id(106)}'); update trip_bucket_list set deleted_at=now() where id='${id(106)}'; commit;`);
  const before=await meta(), owner=await as(1,read),member=await as(2,read);
  assert.equal(owner.places.length,6);assert.equal(owner.records.length,1);assert.equal(member.records.length,1);
  assert.equal(owner.records[0].sources[0].title,'私人來源 1');assert.equal(member.records[0].sources[0].title,'私人來源 2');
  const denied=async()=>{
   for(const n of [3,4]) await as(n,()=>assert.rejects(read(),/IMPORT_FORBIDDEN/));
   await as(2,()=>assert.rejects(q('select app_import_read($1)',[id(81)]),/IMPORT_FORBIDDEN/));
   await q('delete from trip_participants where trip_id=$1 and member_id=$2',[id(80),id(12)]);
   await as(2,()=>assert.rejects(read(),/IMPORT_FORBIDDEN/));
   await q("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'cross_group')",[id(80),id(12)]);
  };
  await denied();
  // An ACL mismatch must abort the DDL transaction before it can commit.
  await db.exec('grant execute on function app_import_read(uuid) to anon');
  await assert.rejects(db.exec(perfTransaction(apply,before,'apply')),/LOCAL_PERF_SNAPSHOT_MISMATCH/);
  await db.exec('rollback');
  assert.equal((await meta()).find(f=>f.signature==='app_import_read(uuid)').definition,before.find(f=>f.signature==='app_import_read(uuid)').definition);
  await db.exec('revoke execute on function app_import_read(uuid) from anon');
  assert.deepEqual(await meta(),before);
  for(const source of [apply,rollback,apply,rollback]) {
   await db.exec(perfTransaction(source,before,source===rollback?'rollback':'apply'));
   if(source===apply) await proveReviewed(db,true);
   assert.deepEqual(await as(1,read),owner);assert.deepEqual(await as(2,read),member);
   assertPrivileges(before,await meta());
   if(source===rollback) assert.deepEqual(await meta(),before);
   await denied();
  }
 } finally {await db.close();}
});
