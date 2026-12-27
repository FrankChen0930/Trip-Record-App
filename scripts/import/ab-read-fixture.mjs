/** Same synthetic fixture for PGlite and the disposable PG17 test runner. */
import assert from 'node:assert/strict';
import { seedOracle, rawVersionSQL } from './oracle-read.mjs';
export const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export async function fixture(db,size) {
 const trip=id(80),q=async(s,a=[])=>(await db.query(s,a)).rows;
 const as=async(n,work,role='authenticated')=>{
  await db.exec(`set role ${role}; set statement_timeout='8s'`);
  await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(n)})]);
  try{return await work();}finally{await db.exec('reset role');}
 };
 for(const n of [1,2,3]) {
  await q('insert into auth.users(id,email) values($1,$2)',[id(n),`ab-${n}@example.test`]);
  await q("insert into trip_members(id,nickname,user_id,status) values($1,'合成旅伴',$2,'active')",[id(n+10),id(n)]);
 }
 await q("insert into groups(id,name) values($1,'合成群組')",[id(70)]);
 await q('insert into group_members(group_id,member_id) values($1,$2)',[id(70),id(11)]);
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date,base_currency) values($1,'合成 AB',$2,'2035-01-16','2035-01-20','KRW')",[trip,id(70)]));
 await q("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'cross_group')",[trip,id(12)]);
 await db.exec('update app_import.state set enabled=true');
 // Reverse insertion order, independent oracle sorts UUIDs.
 for(let n=size;n>=1;n--)await q(`insert into trip_bucket_list(id,trip_id,title,category,price,price_currency,place_id)
 values($1,$2,$3,'attraction',$4,$5,$6)`,[id(1000+n),trip,`合成既有候選 ${n}`,n%5===0?0:n*10,[null,'KRW','JPY','TWD'][n%4],`synthetic-${n}`]);
 const rows=await q('select id,title from trip_bucket_list where trip_id=$1',[trip]);
 const records={1:[],2:[]};
 const read=()=>q('select public.app_import_read($1) r',[trip]).then(r=>r[0].r);
 const expected=async(n,excluded=[],unknown=[])=>seedOracle({rows,version:(await q(rawVersionSQL(trip,excluded)))[0].md5,excluded,unknown,records:records[n]});
 async function edgeCases() {
  await db.exec(`create policy ab_read_fence on trip_bucket_list as restrictive for select to app_import_adapter using(id<>'${id(1000+size-1)}');
   begin;insert into app_recycle.capabilities values(txid_current(),'trip_bucket_list','${id(1000+size)}');
   update trip_bucket_list set deleted_at=now() where id='${id(1000+size)}';commit;
   update trip_bucket_list set price=null where id='${id(1000+size-2)}';`);
  await q('insert into candidate_private_notes(trip_id,candidate_id,member_id,note) values($1,$2,$3,$4)',[trip,id(1001),id(12),'AB private note']);
  for(const n of [1,2]) {
   const items=[1,2].map(k=>({client_ref:`ab-${k}`,kind:'candidate',payload:{name_zh:`合成既有候選 ${k}`},sources:[{title:`AB private ${n}-${k}`,visibility:'personal'}]}));
   await q("insert into app_import.batches(id,actor,trip,request_id,content,receipt) values($1,$2,$3,$4,$5,'{}')",[id(200+n),id(n),trip,`ab-${n}`,JSON.stringify({items})]);
   for(const k of [2,1]) {
    await q("insert into app_import.changes(batch,ref,kind,target,written_row) select $1,$2,'candidate',id,to_jsonb(c) from trip_bucket_list c where id=$3",[id(200+n),items[k-1].client_ref,id(1000+k)]);
    records[n].push({id:id(1000+k),kind:'candidate',payload:items[k-1].payload,sources:items[k-1].sources});
   }
  }
 }
 async function denied() {
  await as(3,()=>assert.rejects(read(),/IMPORT_FORBIDDEN/));
  await as(2,()=>assert.rejects(q('select app_import_read($1)',[id(81)]),/IMPORT_FORBIDDEN/));
  await q('delete from trip_participants where trip_id=$1 and member_id=$2',[trip,id(12)]);
  await as(2,()=>assert.rejects(read(),/IMPORT_FORBIDDEN/));
  await q("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'cross_group')",[trip,id(12)]);
 }
 return {q,as,read,expected,edgeCases,denied,trip,excluded:[id(1000+size-1),id(1000+size)],unknown:[id(1000+size-2)]};
}
