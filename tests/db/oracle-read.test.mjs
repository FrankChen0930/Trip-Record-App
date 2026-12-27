import test from 'node:test';
import assert from 'node:assert/strict';
import { stagingDatabase } from './staging-bootstrap.mjs';
import { loadLayer, fileSql } from '../../scripts/staging/common.mjs';
import { applyReviewed, proveReviewed, assertReviewedMetadata } from './reviewed-sql.mjs';
import { seedOracle, diffCounts, rawVersionSQL } from '../../scripts/import/oracle-read.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
test('independent 200-row seed oracle covers ordering, currencies, zero/unknown, RLS fences and own records',async()=>{
 const db=await stagingDatabase(),trip=id(80);
 const q=async(s,a=[])=>(await db.query(s,a)).rows;
 const as=async(n,work)=>{
  await db.exec('set role authenticated');await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(n)})]);
  try {return await work();} finally {await db.exec('reset role');}
 };
 try {
  for(const f of (await loadLayer('upgrade')).files) await db.exec(await fileSql(f));
  await applyReviewed(db);await proveReviewed(db);
  for(const n of [1,2]) {
   await q('insert into auth.users(id,email) values($1,$2)',[id(n),`oracle-${n}@example.test`]);
   await q("insert into trip_members(id,nickname,user_id,status) values($1,'合成旅伴',$2,'active')",[id(n+10),id(n)]);
  }
  await q("insert into groups(id,name) values($1,'合成群組')",[id(70)]);
  await q('insert into group_members(group_id,member_id) values($1,$2)',[id(70),id(11)]);
  await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date,base_currency) values($1,'合成 oracle',$2,'2035-01-16','2035-01-20','KRW')",[trip,id(70)]));
  await q("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'cross_group')",[trip,id(12)]);
  await db.exec('update app_import.state set enabled=true');
  for(let n=1;n<=200;n++) await q(`insert into trip_bucket_list(id,trip_id,title,category,price,price_currency,place_id)
   values($1,$2,$3,'attraction',$4,$5,$6)`,[id(1000+n),trip,`合成既有候選 ${n}`,n%5===0?0:n*10,[null,'KRW','JPY','TWD'][n%4],`synthetic-${n}`]);
  const rows=await q('select id,title from trip_bucket_list where trip_id=$1',[trip]);
  const check=async(excluded=[],unknown=[],records={})=>{
   const version=(await q(rawVersionSQL(trip,excluded)))[0].md5;
   for(const n of [1,2]) {
    await proveReviewed(db);
    const actual=await as(n,async()=> (await q('select app_import_read($1) r',[trip]))[0].r);
    const expected=seedOracle({rows,version,excluded,unknown,records:records[n]??[]});
    assert.deepEqual(actual.places[0],expected.places[0]);
   assert.deepEqual(diffCounts(actual,expected,{forbiddenIds:excluded,forbiddenText:[`private-${n===1?2:1}`,'private-note']}),{shape:0,version:0,places:0,records:0,forbidden:0});
   }
  };
  await check();
  await db.exec(`create policy oracle_fence on trip_bucket_list as restrictive for select to app_import_adapter using(id<>'${id(1198)}');
   begin;insert into app_recycle.capabilities values(txid_current(),'trip_bucket_list','${id(1200)}');update trip_bucket_list set deleted_at=now() where id='${id(1200)}';commit;
   update trip_bucket_list set price=null where id='${id(1199)}';`);
  await q('insert into candidate_private_notes(trip_id,candidate_id,member_id,note) values($1,$2,$3,$4)',[trip,id(1001),id(12),'private-note']);
  const records={};
  for(const n of [1,2]) {
   const items=[1,2].map(k=>({client_ref:`oracle-${k}`,kind:'candidate',payload:{name_zh:`合成既有候選 ${k}`},sources:[{title:`private-${n}-${k}`,visibility:'personal'}]}));
   await q("insert into app_import.batches(id,actor,trip,request_id,content,receipt) values($1,$2,$3,$4,$5,'{}')",[id(200+n),id(n),trip,`oracle-${n}`,JSON.stringify({items})]);
   records[n]=[];
   for(const k of [2,1]) {
    const item=items[k-1];
    await q("insert into app_import.changes(batch,ref,kind,target,written_row) select $1,$2,'candidate',id,to_jsonb(c) from trip_bucket_list c where id=$3",[id(200+n),item.client_ref,id(1000+k)]);
    records[n].push({id:id(1000+k),kind:'candidate',payload:item.payload,sources:item.sources});
   }
  }
  await check([id(1198),id(1200)],[id(1199)],records);
  // Metadata assertions fail closed on the rejected bypass/privilege variants.
  const good={digest:'e47f7a2468fab08224dcfaf302bad3af',owner:'app_import_adapter',secdef:true,config:['search_path=""'],rolsuper:false,rolbypassrls:false,rolcanlogin:false,rolinherit:false,authenticated:true,anon:false,public_execute:false};
  for(const patch of [{digest:'old'},{owner:'postgres'},{rolbypassrls:true},{config:['search_path=""','row_security=off']},{anon:true},{authenticated:false}]) assert.throws(()=>assertReviewedMetadata({...good,...patch}));
 } finally {await db.close();}
});
