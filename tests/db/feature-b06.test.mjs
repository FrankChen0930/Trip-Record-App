import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stagingDatabase} from './staging-bootstrap.mjs';
import {loadLayer,fileSql} from '../../scripts/staging/common.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const trip=id(80);let db;
const q=async(s,a=[])=>(await db.query(s,a)).rows;
async function as(n,fn,role='authenticated'){
 await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(n?{sub:id(n)}:{})]);await db.exec(`set role ${role}`);
 try{return await fn();}finally{await db.exec('reset role');}
}
const read=async()=>(await q('select app_destinations_read($1) r',[trip]))[0].r;
const segments=[{country:'韓國',city:'首爾',start_date:'2027-01-16',end_date:'2027-01-18',language:'ko',currency:'KRW',timezone:'Asia/Seoul',lat:37.5665,lng:126.978},{country:'日本',city:'東京',start_date:'2027-01-18',end_date:'2027-01-20',language:'ja',currency:'JPY',timezone:'Asia/Tokyo',lat:35.6762,lng:139.6503}];
const save=async(rows=segments,day=true,v)=>(await q('select app_destinations_write($1,$2,$3,$4) r',[trip,v??(await read()).version,day,JSON.stringify(rows)]))[0].r;
before(async()=>{
 db=await stagingDatabase();for(const f of (await loadLayer('upgrade')).files)await db.exec(await fileSql(f));
 for(let n=1;n<=6;n++){
 await q('insert into auth.users(id,email) values($1,$2)',[id(n),`b06-${n}@example.test`]);
 await q("insert into trip_members(id,nickname,user_id,status) values($1,$2,$3,'active')",[id(n+10),`合成旅伴${n}`,id(n)]);
 }
 await db.exec(`insert into groups(id,name) values('${id(70)}','合成圈'),('${id(71)}','另一圈');insert into group_members(group_id,member_id) values('${id(70)}','${id(11)}'),('${id(71)}','${id(14)}');`);
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'B06',$2,'2027-01-16','2027-01-20')",[trip,id(70)]));
 await db.exec(`insert into trip_participants(trip_id,member_id,kind) values('${trip}','${id(12)}','cross_group'),('${trip}','${id(13)}','one_off'),('${trip}','${id(16)}','one_off');`);
});
after(async()=>{await db?.close();});
test('B06 ordered cross-country segments and shared Day 0 persist across identities; stale version is atomic',async()=>{
 await as(1,async()=>{
 assert.deepEqual((await read()).segments,[]);assert.equal((await read()).day_zero,false);
 const old=(await read()).version;const r=await save();assert.ok(r.version>old);assert.deepEqual(r.segments,segments);
 await assert.rejects(save([],false,old),/VERSION_CONFLICT/);assert.deepEqual(await read(),r);
 });
 await as(3,async()=>{assert.equal((await read()).day_zero,true);assert.deepEqual((await save(segments,false)).segments,segments);});
 await as(2,async()=>{assert.equal((await read()).day_zero,false);await save();});
});
test('B06 outsider, other circle, anon, revoked participant and suspended one-off cannot read/write',async()=>{
 const v=Number((await q('select version from trips where id=$1',[trip]))[0].version);
 for(const n of [4,5])await as(n,async()=>{await assert.rejects(q('select app_destination_candidate($1,$2,$3,$4)',[trip,v,JSON.stringify({title:'拒絕',category:'spot'}),'KRW']),/FORBIDDEN/);await assert.rejects(read(),/FORBIDDEN/);await assert.rejects(save([],false,v),/FORBIDDEN/);});
 await as(null,async()=>{await assert.rejects(read(),/permission denied/);await assert.rejects(save([],false,v),/permission denied/);},'anon');
 await db.exec(`delete from trip_participants where trip_id='${trip}' and member_id='${id(12)}'; update trip_members set status='suspended' where id='${id(16)}';`);
 for(const n of [2,6])await as(n,async()=>{await assert.rejects(read(),/FORBIDDEN/);await assert.rejects(save([],false,v),/FORBIDDEN/);});
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'另一趟 B06',$2,'2027-01-16','2027-01-20')",[id(81),id(70)]));
 await as(3,async()=>{await assert.rejects(q('select app_destinations_read($1)',[id(81)]),/FORBIDDEN/);await assert.rejects(q('select app_destinations_write($1,1,false,$2)',[id(81),'[]']),/FORBIDDEN/);await assert.rejects(q('select * from app_destinations.segments'),/permission denied/);await assert.rejects(q('update app_destinations.settings set day_zero=false'),/permission denied/);});
});
test('B06 invalid range/order, timezone, coordinates, currency, nulls and oversized lists roll back every change',async()=>{
 await as(1,async()=>{
 const before=await read();
 for(const rows of [segments.toReversed(),[{...segments[0],start_date:'2027-01-15'}],[{...segments[0],end_date:'2027-01-21'}],[{...segments[0],end_date:'2027-01-15'}],[{...segments[0],timezone:'Invalid/Zone'}],[{...segments[0],lat:91}],[{...segments[0],lng:181}],[{...segments[0],lat:'NaN'}],[{...segments[0],city:null}],[{...segments[0],language:'bad_language'}],[{...segments[0],currency:'ZZZ'}],Array(51).fill(segments[0]),[{}],{}]){
 await assert.rejects(save(rows));assert.deepEqual(await read(),before);
 }
 await assert.rejects(save(segments,null));assert.deepEqual(await read(),before);
 });
});
test('B06 plan estimate retains segment currency; undated itinerary stays NULL on read',async()=>{
 await as(1,async()=>{
 const v=(await read()).version;
 const candidate=(await q('select app_destination_candidate($1,$2,$3,$4) r',[trip,v,JSON.stringify({title:'B06 未定行程',category:'spot',price:12000}),'KRW']))[0].r.id;
 assert.equal((await q('select price_currency from trip_bucket_list where id=$1',[candidate]))[0].price_currency,'KRW');
 await save(); // segment changes never rewrite existing estimate currency
 assert.equal((await q('select price_currency from trip_bucket_list where id=$1',[candidate]))[0].price_currency,'KRW');
 await q('select app_pretrip_write($1,$2,$3,$4)',[trip,'place',JSON.stringify({candidateId:candidate,day:1}),(await read()).version]);
 const item=(await q('select * from app_formal_itinerary($1)',[trip]))[0];assert.equal(item.start_time,null);
 await assert.rejects(q('select app_destination_candidate($1,$2,$3,$4)',[trip,(await read()).version,'{}','ZZZ']),/CURRENCY/);
 });
});
test('B06 archived trip readable but immutable; replay and rollback retain data with explicit EXECUTE revokes',async()=>{
 await as(1,async()=>{
 await q("select app_transition_trip($1,'complete',$2,'合成完成')",[trip,(await read()).version]);
 await q("select app_transition_trip($1,'archive',$2,'合成封存')",[trip,(await read()).version]);
 const before=await read();await assert.rejects(save(),/FORBIDDEN/);assert.deepEqual(await read(),before);
 });
 const migration=await readFile('supabase/phase4/20261226000200_destinations.sql','utf8');await db.exec(migration);await db.exec(migration);
 for(const name of ['app_destinations_read(uuid)','app_destinations_write(uuid,integer,boolean,jsonb)','app_destination_candidate(uuid,integer,jsonb,text)'])assert.equal((await q('select has_function_privilege($1,$2,$3) ok',['anon',name,'EXECUTE']))[0].ok,false);
 await db.exec(await readFile('supabase/phase4/20261226000200_destinations.rollback.sql','utf8'));
 await as(1,()=>assert.rejects(read(),/permission denied/));assert.equal((await q('select count(*) n from app_destinations.segments'))[0].n,2);
 await db.exec(migration);await as(3,async()=>assert.deepEqual((await read()).segments,segments));
});
