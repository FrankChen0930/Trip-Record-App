import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stagingDatabase} from './staging-bootstrap.mjs';
import {loadLayer,fileSql} from '../../scripts/staging/common.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db,trip=id(80),candidate,A,B,guardCandidate;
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
 await as(1,()=>q("select app_confirm_day($1,2,'2027-01-17')",[trip]));
 const visits=await q('select * from actual_visits order by id');assert.ok(visits.length>0);
 const snapshots=(await q('select * from trip_plan_snapshots')).length;
 await db.exec(`create function public.synthetic_apply_fail() returns trigger language plpgsql as $$begin if new.active_plan_id is distinct from old.active_plan_id then raise exception 'SYNTHETIC_FAILURE'; end if; return new; end$$;create trigger zz_synthetic_failure before update on trips for each row execute function public.synthetic_apply_fail();`);
 await as(1,()=>assert.rejects(write('apply',{planId:B}),/SYNTHETIC_FAILURE/));
 assert.equal((await q('select active_plan_id from trips where id=$1',[trip]))[0].active_plan_id,A);
 assert.equal((await q('select * from trip_plan_snapshots')).length,snapshots);assert.deepEqual(await q('select * from actual_visits order by id'),visits);
 await db.exec('drop trigger zz_synthetic_failure on trips; drop function public.synthetic_apply_fail();');
 for(const pid of [B,A,B,A]) await as(1,()=>write('apply',{planId:pid}));
 assert.deepEqual(await q('select * from actual_visits order by id'),visits);
 for(const table of ['flight_segments','lodging_stays','trip_expenses']) assert.equal((await q(`select * from ${table}`)).length,1);
});
test('R13 shared projection excludes published inactive plans for existing and later spectators',async()=>{
 await as(1,async()=>{
  for(const item of await q('select * from app_pretrip_items($1)',[trip])) await q("select app_publish_trip_item($1,'itinerary',$2,true)",[trip,item.id]);
  await write('apply',{planId:B});
 });
 await q("insert into trip_itinerary(id,trip_id,day,location,item_type,phase1_shared) values($1,$2,1,'合成共用活動','activity',true)",[id(989),trip]);
 await q('update trip_itinerary set plan_id=null where id=$1',[id(989)]);
 await db.query('insert into group_members(group_id,member_id) values($1,$2)',[id(70),id(15)]);
 try {
  const expected=(await q('select id from trip_itinerary where trip_id=$1 and (plan_id is null or plan_id=$2)',[trip,B])).map(i=>i.id);
  for(const actor of [4,5]) await as(actor,async()=>{
   const shared=(await q('select app_trip_shared_content($1) r',[trip]))[0].r;
   assert.deepEqual(shared.itinerary.map(i=>i.id).sort(),expected.sort());
  });
 } finally {
  await q('delete from trip_itinerary where id=$1',[id(989)]);
  await db.query('delete from group_members where group_id=$1 and member_id=$2',[id(70),id(15)]);
  await as(1,()=>write('apply',{planId:A}));
 }
});
test('R13 draft RPC returns activities only, never holder-only ticket data',async()=>{
 const ticket=id(990);
 await q("insert into trip_itinerary(id,trip_id,day,location,item_type,note) values($1,$2,1,'合成票券','ticket','合成持有人秘密')",[ticket,trip]);
 try {
  for(const actor of [1,2]) await as(actor,async()=>{
   const items=await q('select * from app_pretrip_items($1)',[trip]);
   assert.ok(items.length>0);
   assert.ok(items.every(i=>i.item_type==='activity'));
   assert.ok(!items.some(i=>i.id===ticket));
   assert.deepEqual(await q('select * from trip_itinerary where id=$1',[ticket]),[]);
  });
 } finally {await q('delete from trip_itinerary where id=$1',[ticket]);}
});
test('R13 old insert/delete placement cannot cascade a new candidate; legacy deletion still works',async()=>{
 const cid=guardCandidate=(await as(1,()=>write('candidate',{category:'attraction',title:'合成舊客戶端候選',privateNote:'合成私註',intent:'must'}))).id;
 await as(1,async()=>{
  for(const name of ['合成一','合成二']) {const list=await write('create_list',{name});await write('list_add',{candidateId:cid,listId:list.id});}
  await write('vote',{candidateId:cid,preference:3});
 });
 await as(2,()=>write('vote',{candidateId:cid,preference:2}));
 const tables=['trip_bucket_list','candidate_votes','candidate_private_notes','candidate_list_items'];
 const saved=await Promise.all(tables.map(t=>q(`select * from ${t} where ${t==='trip_bucket_list'?'id':'candidate_id'}=$1`,[cid])));
 await as(1,async()=>{
  await assert.rejects(db.exec(`begin; insert into trip_itinerary(trip_id,day,location,item_type) values('${trip}',1,'合成舊式搬移','activity'); delete from trip_bucket_list where id='${cid}'; commit;`),/CANDIDATE_DELETE_FORBIDDEN/);
  await db.exec('rollback');
  const orphan=(await q("insert into trip_itinerary(trip_id,day,location,item_type) values($1,1,'合成分開請求','activity') returning id",[trip]))[0].id;
  await assert.rejects(q('delete from trip_bucket_list where id=$1',[cid]),/CANDIDATE_DELETE_FORBIDDEN/);
  assert.equal((await q('delete from trip_itinerary where id=$1 returning id',[orphan])).length,1,'legacy client can compensate its first insert');
 });
 assert.deepEqual(await Promise.all(tables.map(t=>q(`select * from ${t} where ${t==='trip_bucket_list'?'id':'candidate_id'}=$1`,[cid]))),saved);
 assert.deepEqual(await q("select id from trip_itinerary where location='合成舊式搬移'"),[]);
 await db.exec(`insert into trips(id,name,group_id,legacy_eligible,legacy_group_edit) values('${id(82)}','合成可編舊旅程','${id(70)}',true,true);insert into legacy_trip_access(trip_id,member_id) values('${id(82)}','${id(11)}');`);
 await as(1,async()=>{
  const old=(await q("insert into trip_bucket_list(trip_id,category,title) values($1,'attraction','合成舊候選') returning id",[id(82)]))[0].id;
  assert.equal((await q('delete from trip_bucket_list where id=$1 returning id',[old])).length,1);
 });
});
test('R13 flag-off RPC placement without a plan parameter preserves candidate, lists, votes and private note on return',async()=>{
 const saved=await Promise.all(['candidate_votes','candidate_private_notes','candidate_list_items'].map(t=>q(`select * from ${t} where candidate_id=$1`,[candidate])));
 await as(1,async()=>{
  const placed=await write('place',{candidateId:candidate,day:1,time:'09:30'});
  const row=(await q('select * from trip_itinerary where id=$1',[placed.id]))[0];
  assert.equal(row.candidate_id,candidate);assert.equal(row.plan_id,A);assert.equal(row.start_time,'09:30:00');
  await write('unplace',{itemId:placed.id});
 });
 assert.deepEqual(await Promise.all(['candidate_votes','candidate_private_notes','candidate_list_items'].map(t=>q(`select * from ${t} where candidate_id=$1`,[candidate]))),saved);
 assert.equal((await q('select intent from trip_bucket_list where id=$1',[candidate]))[0].intent,'must');
});
test('R15 delete and unplace clear participation atomically and retain candidates, votes, notes and visit snapshots',async()=>{
 for(const mode of ['unplace','delete']) await as(1,async()=>{
  const item=(await write('place',{candidateId:candidate,day:1})).id;
  await q('select app_set_activity_participation($1,$2,false,$3)',[trip,item,'合成分組']);
  await q("select app_confirm_day($1,1,'2027-01-16')",[trip]);
  await q('select app_set_activity_participation($1,$2,true,$3)',[trip,item,'合成略過']);
  const tables=['trip_bucket_list','candidate_votes','candidate_private_notes','candidate_list_items'];
  const saved=[];for(const t of tables)saved.push(await q(`select * from ${t} where ${t==='trip_bucket_list'?'id':'candidate_id'}=$1`,[candidate]));
  const visits=await q('select * from actual_visits where itinerary_id=$1',[item]);assert.equal(visits.length,1);
  if(mode==='unplace')await write('unplace',{itemId:item});else assert.equal((await q('delete from trip_itinerary where id=$1 returning id',[item])).length,1);
  assert.deepEqual(await q('select * from activity_participation where itinerary_id=$1',[item]),[]);
  assert.deepEqual(await q('select * from actual_visits where id=$1',[visits[0].id]),visits.map(v=>({...v,itinerary_id:null})));
  for(let i=0;i<tables.length;i++)assert.deepEqual(await q(`select * from ${tables[i]} where ${i===0?'id':'candidate_id'}=$1`,[candidate]),saved[i]);
 });
});
test('R13 first flag-off placement creates a formal plan atomically and rejects stale CAS',async()=>{
 const fresh=id(83);
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成新旅程',$2,'2027-01-16','2027-01-20')",[fresh,id(70)]));
 await as(1,async()=>{
  const cid=(await q("insert into trip_bucket_list(trip_id,category,title,note) values($1,'attraction','合成首次安排','合成共用筆記') returning id",[fresh]))[0].id;
  const v=(await q('select version from trips where id=$1',[fresh]))[0].version;
  const args=[fresh,'place',JSON.stringify({candidateId:cid,day:1,time:'09:00'}),v];
  await assert.rejects(q('select app_pretrip_write($1,$2,$3,$4)',[fresh,'place',JSON.stringify({candidateId:cid,day:99}),v]),/DAY_OUT_OF_RANGE/);
  assert.equal((await q('select * from trip_plans where trip_id=$1',[fresh])).length,0);
  assert.equal((await q('select active_plan_id from trips where id=$1',[fresh]))[0].active_plan_id,null);
  const result=(await q('select app_pretrip_write($1,$2,$3,$4) r',args))[0].r;
  const row=(await q('select * from trip_itinerary where id=$1',[result.id]))[0];
  assert.equal(row.candidate_id,cid);assert.equal(row.note,'合成共用筆記');
  assert.equal(row.plan_id,(await q('select active_plan_id from trips where id=$1',[fresh]))[0].active_plan_id);
  await assert.rejects(q('select app_pretrip_write($1,$2,$3,$4)',args),e=>e.code==='40001');
  assert.equal((await q('select * from trip_plans where trip_id=$1',[fresh])).length,1);
  assert.equal((await q('select * from trip_itinerary where trip_id=$1',[fresh])).length,1);
  assert.equal((await q('select * from trip_bucket_list where id=$1',[cid])).length,1);
 });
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
 const expected=(await q('select id from trip_itinerary where trip_id=$1 and (plan_id is null or plan_id=(select active_plan_id from trips where id=$1)) and phase1_shared',[trip])).map(i=>i.id);
 await as(4,async()=>{
  const shared=(await q('select app_trip_shared_content($1) r',[trip]))[0].r;
  assert.deepEqual(shared.itinerary.map(i=>i.id).sort(),expected.sort());
 });
 await as(1,()=>assert.rejects(q('delete from trip_bucket_list where id=$1',[guardCandidate]),/CANDIDATE_DELETE_FORBIDDEN/));
});
