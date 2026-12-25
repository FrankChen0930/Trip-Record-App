import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stagingDatabase} from './staging-bootstrap.mjs';
import {loadLayer,fileSql} from '../../scripts/staging/common.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db,trip=id(80),candidate,A,B;
const q=async(sql,args=[]) => (await db.query(sql,args)).rows;
async function as(n,action,role='authenticated') {
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(n?{sub:id(n)}:{})]);
 await db.exec(`set role ${role}`);
 try{return await action();}finally{await db.exec('reset role');}
}
const version=async()=>Number((await q('select version from trips where id=$1',[trip]))[0]?.version??1);
async function write(action,data={},expected){return (await q('select app_pretrip_write($1,$2,$3,$4) r',[trip,action,JSON.stringify(data),expected??await version()]))[0].r;}
before(async()=>{
 db=await stagingDatabase();
 for(const f of (await loadLayer('upgrade')).files) await db.exec(await fileSql(f));
 for(let n=1;n<=5;n++) {
  await q('insert into auth.users(id,email) values($1,$2)',[id(n),`pretrip-${n}@example.test`]);
  await q("insert into trip_members(id,nickname,user_id,status) values($1,$2,$3,'active')",[id(n+10),`合成旅伴${n}`,id(n)]);
 }
 await db.exec(`insert into groups(id,name) values('${id(70)}','合成群組'); insert into group_members(group_id,member_id) values('${id(70)}','${id(11)}'),('${id(70)}','${id(14)}');`);
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成韓國行',$2,'2027-01-16','2027-01-20')",[trip,id(70)]));
 await db.exec(`insert into trip_participants(trip_id,member_id,kind) values('${trip}','${id(12)}','cross_group'),('${trip}','${id(13)}','one_off');`);
});
after(async()=>{await db?.close();});
test('new categories, zero price, same-name branches, scoped private note and three lists',async()=>{
 await as(1,async()=>{
  for(const category of ['spot','restaurant','cafe','shopping','accommodation','entertainment','nightlife','transport','amenity','medical','other']) {
   const r=await write('candidate',{category,title:'合成同名分店',price:0,address:`合成${category}分店`,lat:37,lng:127,sourceUrl:'https://example.test/public',privateSourceUrl:'https://example.test/private',privateNote:'合成私註',intent:'must'});
   candidate=r.id;
  }
  assert.equal((await q('select * from trip_bucket_list where trip_id=$1',[trip])).length,11);
  assert.equal((await q('select * from candidate_private_notes')).length,11);
  const lists=[];
  for(const name of ['甲','乙','丙']) {const list=await write('create_list',{name});lists.push(list.id);await write('list_add',{candidateId:candidate,listId:list.id});}
  await write('list_remove',{candidateId:candidate,listId:lists[0]});
  assert.equal((await q('select * from candidate_list_items')).length,2);
 });
 await as(2,async()=>assert.deepEqual(await q('select * from candidate_private_notes'),[]));
});
test('eligible voters exclude unbound accounting names',async()=>{
 await db.exec(`insert into trip_members(id,nickname,status) values('${id(16)}','合成未綁定','unbound');insert into trip_participants(trip_id,member_id,kind) values('${trip}','${id(16)}','unbound');`);
 await as(1,async()=>{const voters=await q('select * from app_pretrip_voters($1)',[trip]);assert.equal(voters.length,3);assert.ok(!voters.some(m=>m.member_id===id(16)));});
});
test('five levels one vote per participant, neutral, replace, withdraw; no forged writes',async()=>{
 for(const [actor,preference] of [[1,3],[2,0],[3,-3]]) await as(actor,()=>write('vote',{candidateId:candidate,preference}));
 assert.equal((await q('select * from candidate_votes')).length,3);
 await as(2,async()=>{
  await write('vote',{candidateId:candidate,preference:2});
  assert.equal((await q('select preference from candidate_votes where member_id=$1',[id(12)]))[0].preference,2);
  await write('vote',{candidateId:candidate,preference:null});
  await assert.rejects(write('vote',{candidateId:candidate,preference:1}),e=>e.code==='23514');
  await assert.rejects(q('insert into candidate_votes values($1,$2,$3,3)',[trip,candidate,id(11)]),e=>e.code==='42501');
 });
 await assert.rejects(q('insert into candidate_votes values($1,$2,$3,0)',[trip,candidate,id(11)]),e=>e.code==='23505');
 for(const actor of [4,5]) await as(actor,async()=>{
  assert.deepEqual(await q('select * from candidate_votes'),[]);
  await assert.rejects(write('vote',{candidateId:candidate,preference:0}),e=>e.code==='42501');
 });
});
test('B02 relation retains candidate, last removal restores intent; independent plans and CAS apply snapshot',async()=>{
 await as(1,async()=>{
  A=(await write('create_plan',{name:'A'})).id;B=(await write('create_plan',{name:'B'})).id;
  const first=(await write('place',{candidateId:candidate,planId:A,day:1})).id;
  await write('place',{candidateId:candidate,planId:A,day:2});
  await write('unplace',{itemId:first});
  assert.equal((await q('select * from trip_itinerary where candidate_id=$1 and plan_id=$2',[candidate,A])).length,1);
  const last=(await q('select id from trip_itinerary where candidate_id=$1 and plan_id=$2',[candidate,A]))[0].id;
  await write('unplace',{itemId:last});
  assert.equal((await q('select * from trip_itinerary where candidate_id=$1 and plan_id=$2',[candidate,A])).length,0);
  const retained=(await q('select intent,price,address,category from trip_bucket_list where id=$1',[candidate]))[0];
  assert.equal(retained.intent,'must');assert.equal(Number(retained.price),0);assert.equal(retained.address,'合成other分店');assert.equal(retained.category,'other');
  await write('place',{candidateId:candidate,planId:A,day:2});
  await write('place',{candidateId:candidate,planId:B,day:3});
  const v=await version();
  await write('apply',{planId:B},v);
  const before=(await q('select * from trip_plan_snapshots'));
  assert.equal(before.length,1);assert.equal(before[0].plan_id,A);assert.equal(before[0].items.length,1);
  assert.equal((await q('select * from app_formal_itinerary($1)',[trip]))[0].day,3);
  await assert.rejects(write('apply',{planId:A},v),e=>e.code==='40001');
  assert.equal((await q('select * from trip_plan_snapshots')).length,1);
  await write('apply',{planId:A});
  assert.equal((await q('select * from app_formal_itinerary($1)',[trip]))[0].day,2);
  assert.equal((await q('select * from app_pretrip_items($1)',[trip])).length,2);
  assert.equal((await q('select * from trip_itinerary')).length,1,'older readers cannot mix in draft rows');
  await write('create_plan',{name:'C'});
  await assert.rejects(write('create_plan',{name:'D'}),/PLAN_LIMIT/);
 });
 await as(2,async()=>await assert.rejects(write('apply',{planId:B}),/ORGANIZER_REQUIRED/));
});
test('formal readers and bulk transport cannot modify independent draft',async()=>{
 await as(1,async()=>{
  const before=await q('select * from app_pretrip_items($1)',[trip]);
  const draft=before.find(i=>i.plan_id===B);
  await q("select app_update_formal_transport($1,'步行')",[trip]);
  const after=await q('select * from app_pretrip_items($1)',[trip]);
  assert.deepEqual(after.find(i=>i.id===draft.id),draft);
  assert.equal(after.find(i=>i.plan_id===A).transport_type,'步行');
  assert.equal((await q('select * from app_formal_itineraries(array[$1::uuid])',[trip])).length,1);
 });
});
test('apply never duplicates shared flights/lodging/expenses/visits; transactional failure reverts pointer and snapshot',async()=>{
 await db.exec(`insert into flight_segments(trip_id,dep_local,dep_tz,arr_local,arr_tz) values('${trip}','2027-01-16 08:00','Asia/Taipei','2027-01-16 11:30','Asia/Seoul');
 insert into lodging_stays(trip_id,name,check_in_local,check_out_local,tz) values('${trip}','合成住宿','2027-01-16','2027-01-20','Asia/Seoul');
 insert into trip_expenses(trip_id,item_name,amount,payer,participants) values('${trip}','合成支出',0,'合成',array['合成']);`);
 const snapshots=(await q('select * from trip_plan_snapshots')).length;
 await db.exec(`create function public.synthetic_apply_fail() returns trigger language plpgsql as $$begin if new.active_plan_id is distinct from old.active_plan_id then raise exception 'SYNTHETIC_FAILURE'; end if; return new; end$$;create trigger zz_synthetic_failure before update on trips for each row execute function public.synthetic_apply_fail();`);
 await as(1,()=>assert.rejects(write('apply',{planId:B}),/SYNTHETIC_FAILURE/));
 assert.equal((await q('select active_plan_id from trips where id=$1',[trip]))[0].active_plan_id,A);
 assert.equal((await q('select * from trip_plan_snapshots')).length,snapshots);
 await db.exec('drop trigger zz_synthetic_failure on trips; drop function public.synthetic_apply_fail();');
 for(const pid of [B,A,B,A]) await as(1,()=>write('apply',{planId:pid}));
 for(const table of ['flight_segments','lodging_stays','trip_expenses']) assert.equal((await q(`select * from ${table}`)).length,1);
});
test('cross-trip keys rejected, legacy categories stay fenced, closed lifecycle and revoked member deny',async()=>{
 await db.exec(`insert into trips(id,name,group_id,legacy_eligible,legacy_group_edit) values('${id(81)}','合成歷史旅程','${id(70)}',true,true);insert into legacy_trip_access(trip_id,member_id) values('${id(81)}','${id(11)}');`);
 await as(1,async()=>{
  await assert.rejects(q("insert into trip_bucket_list(trip_id,category,title) values($1,'cafe','拒絕')",[id(81)]),e=>e.code==='42501');
  await assert.rejects(write('place',{candidateId:candidate,planId:id(999),day:1}),e=>e.code==='42501');
 });
 for(const state of ['completed','archived']) {
  await db.query('update trips set lifecycle=$1,manual_lifecycle=$1 where id=$2',[state,trip]);
  await as(1,()=>assert.rejects(write('vote',{candidateId:candidate,preference:3}),e=>e.code==='42501'));
 }
 await db.query("update trips set lifecycle='planning',manual_lifecycle=null where id=$1",[trip]);
 await db.query('delete from trip_participants where trip_id=$1 and member_id=$2',[trip,id(12)]);
 await as(2,async()=>{assert.deepEqual(await q('select * from candidate_votes'),[]);await assert.rejects(write('vote',{candidateId:candidate,preference:0}),e=>e.code==='42501');});
});
test('global operation fence also closes definer draft/voter reads',async()=>{
 await db.exec('update app_phase1.state set active=false');
 try {await as(1,async()=>{
  assert.deepEqual(await q('select * from app_pretrip_items($1)',[trip]),[]);
  assert.deepEqual(await q('select * from app_pretrip_voters($1)',[trip]),[]);
  assert.deepEqual(await q('select * from candidate_private_notes'),[]);
  await assert.rejects(write('candidate',{category:'spot',title:'合成禁止'}),e=>e.code==='42501');
 });}finally{await db.exec('update app_phase1.state set active=true');}
});
test('anon denied; rollback disables writes without losing snapshots or merging plans',async()=>{
 await as(null,async()=>{
  await assert.rejects(q('select * from candidate_private_notes'),e=>e.code==='42501');
  await assert.rejects(write('apply',{planId:A}),e=>e.code==='42501');
 },'anon');
 const before=await q('select * from trip_plan_snapshots');
 await db.exec(await readFile(new URL('../../supabase/phase2/20261226000400_pretrip.rollback.sql',import.meta.url),'utf8'));
 await as(1,()=>assert.rejects(write('apply',{planId:B}),e=>e.code==='42501'));
 assert.deepEqual(await q('select * from trip_plan_snapshots'),before);
});
