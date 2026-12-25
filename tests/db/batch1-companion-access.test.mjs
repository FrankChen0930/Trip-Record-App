import { deletePhoto } from '../../features/photos/lib/deletePhoto.ts';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stagingDatabase } from './staging-bootstrap.mjs';
import { loadLayer, fileSql } from '../../scripts/staging/common.mjs';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db;
const rows = async (sql,args=[]) => (await db.query(sql,args)).rows;
async function as(n, action, role='authenticated') {
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(n ? {sub:id(n)} : {})]);
 await db.exec(`set role ${role}`);
 try { return await action(); } finally { await db.exec('reset role'); }
}
before(async()=>{
 db=await stagingDatabase();
 const layer=await loadLayer('upgrade');
 for(const file of layer.files) await db.exec(await fileSql(file));
 // Distinct actor per role, all fictional. Platform owner is deliberately not a participant.
 for(const [n,label] of [[201,'主辦'],[202,'同群同行'],[203,'跨群同行'],[204,'單次同行'],[205,'旁觀'],[206,'外人'],[207,'後加入旁觀'],[208,'平台管理']]) {
  await db.query('insert into auth.users(id,email) values($1,$2)',[id(n),`demo-${n}@example.test`]);
  await db.query("insert into trip_members(id,nickname,user_id,status,platform_role) values($1,$2,$3,'active',$4)",[id(n+100),`合成${label}`,id(n),n===208?'owner':'member']);
 }
 await db.exec(`insert into trip_members(id,nickname,status) values('${id(309)}','合成未綁定分帳者','unbound');
 insert into groups(id,name) values('${id(310)}','合成朋友圈甲'),('${id(311)}','合成朋友圈乙');
 insert into group_members(group_id,member_id) values
 ('${id(310)}','${id(301)}'),('${id(310)}','${id(302)}'),('${id(310)}','${id(305)}'),('${id(310)}','${id(307)}'),
 ('${id(311)}','${id(303)}'),('${id(311)}','${id(306)}');`);
 await as(201,()=>rows("insert into trips(id,name,group_id,start_date,end_date,base_currency) values($1,'合成韓國同行旅程',$2,'2027-01-16','2027-01-20','KRW') returning id",[id(340),id(310)]));
 await db.exec(`insert into trip_participants(trip_id,member_id,kind) values
 ('${id(340)}','${id(302)}','group_member'),('${id(340)}','${id(303)}','cross_group'),('${id(340)}','${id(304)}','one_off'),('${id(340)}','${id(309)}','unbound');
 insert into trip_itinerary(id,trip_id,day,location,item_type,phase1_shared,note) values
 ('${id(350)}','${id(340)}',1,'合成分享站','activity',true,'合成私人註記'),
 ('${id(351)}','${id(340)}',1,'合成草稿站','activity',false,'不公開');
 insert into flight_segments(id,trip_id,flight_no,dep_local,dep_tz,arr_local,arr_tz,created_by) values
 ('${id(360)}','${id(340)}','DEMO101','2027-01-16 08:00','Asia/Taipei','2027-01-16 11:30','Asia/Seoul','${id(301)}');
 insert into flight_segment_passengers values('${id(360)}','${id(303)}'),('${id(360)}','${id(304)}');
 insert into lodging_stays(id,trip_id,name,check_in_local,check_out_local,tz,total_price_minor,currency,free_cancel_until) values
 ('${id(370)}','${id(340)}','合成旅館','2027-01-16 15:00','2027-01-20 11:00','Asia/Seoul',100000,'KRW','2027-01-10T00:00:00Z');
 insert into lodging_stay_members values('${id(370)}','${id(303)}');
 insert into transport_segments(id,trip_id,mode,price_minor,currency) values('${id(380)}','${id(340)}','walk',0,'KRW');`);
});
after(async()=>{await db?.close();});
for(const [actor,role] of [[201,'organizer'],[202,'participant'],[203,'participant'],[204,'participant']]) test(`positive: ${actor} ${role} opens new trip, independent companions and own KRW expenses`,async()=>{
 await as(actor,async()=>{
  assert.equal((await rows('select app_trip_role($1) role',[id(340)]))[0].role,role);
  assert.equal((await rows('select id from trips where id=$1',[id(340)])).length,1);
  const companions=await rows('select * from app_list_trip_participants($1)',[id(340)]);
  assert.equal(companions.length,5); assert.ok(companions.some(p=>p.member_id===id(309)&&p.kind==='unbound'));
  const own=await rows("insert into trip_expenses(trip_id,item_name,amount,payer,participants,currency,amount_minor) values($1,'合成午餐',100,'歷史顯示快照',array['合成未綁定分帳者'],'KRW',100) returning id,created_by",[id(340)]);
  assert.equal(own[0].created_by,id(actor+100));
  assert.equal((await rows("update trip_expenses set item_name='合成修正' where id=$1 returning id",[own[0].id])).length,1);
  assert.equal((await rows("select app_recycle_write('expense',$1,'delete',$2) r",[own[0].id,(await rows('select version from trips where id=$1',[id(340)]))[0].version]))[0].r.id,own[0].id);
  assert.equal((await rows('select total_price_minor,currency,free_cancel_until from lodging_stays')).length,1);
  assert.equal((await rows('select * from transport_segments')).length,1);
 });
});
test('positive: flight data and passenger links only returned to corresponding passengers',async()=>{
 for(const n of [203,204]) await as(n,async()=>{
  assert.equal((await rows('select flight_no from flight_segments')).length,1);
  assert.deepEqual((await rows('select member_id from flight_segment_passengers')).map(r=>r.member_id),[id(n+100)]);
 });
 for(const n of [201,202,205,206,207,208]) await as(n,async()=>{
  assert.deepEqual(await rows('select * from flight_segments'),[]);
  assert.deepEqual(await rows('select * from flight_segment_passengers'),[]);
 });
});
test('positive: creator inserts flight before links without RETURNING, then passenger can read it',async()=>{
 await as(201,async()=>{
  await rows("insert into flight_segments(id,trip_id,dep_local,dep_tz,arr_local,arr_tz) values($1,$2,'2027-01-16 08:00','Asia/Taipei','2027-01-16 11:30','Asia/Seoul')",[id(361),id(340)]);
  assert.equal((await rows('select * from flight_segments where id=$1',[id(361)])).length,0);
  await rows('insert into flight_segment_passengers values($1,$2)',[id(361),id(302)]);
 });
 await as(202,()=>rows('select * from flight_segments where id=$1',[id(361)]).then(r=>assert.equal(r.length,1)));
});
test('denials: non-passenger participants cannot self-grant flight access through passenger INSERT',async()=>{
 for(const n of [202,203,204,205,206,208]) await as(n,async()=>{
  await assert.rejects(rows('insert into flight_segment_passengers values($1,$2)',[id(360),id(n+100)]),e=>e.code==='42501');
 });
});
test('denials: spectators get summary/shared allowlist only; outsider and owner get nothing',async()=>{
 for(const n of [205,207,206,208]) await as(n,async()=>{
  const related=[205,207].includes(n);
  const summaries=await rows('select * from app_trip_summaries()');
  assert.equal(summaries.length,related?1:0);
  if(related) assert.deepEqual(Object.keys(summaries[0]).sort(),['id','name','cover_url','start_date','end_date'].sort());
  const content=(await rows('select app_trip_shared_content($1) c',[id(340)]))[0].c;
  if(related) {
   assert.equal(content.itinerary.length,1); assert.equal(content.itinerary[0].location,'合成分享站');
   assert.ok(!JSON.stringify(content).includes('合成私人註記')); assert.ok(!JSON.stringify(content).includes('合成草稿站'));
  } else assert.equal(content,null);
  for(const table of ['trips','trip_itinerary','trip_expenses','lodging_stays','lodging_stay_members','transport_segments','wallet_items','booking_private_details']) assert.equal((await rows(`select * from ${table}`)).length,0,`${n} ${table}`);
  await assert.rejects(rows('select * from app_list_trip_participants($1)',[id(340)]),e=>e.code==='42501');
  await assert.rejects(rows("insert into trip_expenses(trip_id,item_name,amount,payer,participants) values($1,'禁止',0,'合成',array['合成'])",[id(340)]),e=>e.code==='42501');
 });
});
test('denials: cannot forge expense author, modify others (including organizer), move trip or claim history',async()=>{
 const expense=await as(203,()=>rows("insert into trip_expenses(trip_id,item_name,amount,payer,participants) values($1,'合成作者測試',0,'合成',array['合成']) returning id",[id(340)]));
 for(const n of [201,202,204]) await as(n,async()=>{
  assert.deepEqual(await rows("update trip_expenses set amount=1 where id=$1 returning id",[expense[0].id]),[]);
  await assert.rejects(rows('delete from trip_expenses where id=$1 returning id',[expense[0].id]),e=>e.code==='42501');
 });
 await as(203,async()=>{
  await assert.rejects(rows("insert into trip_expenses(trip_id,item_name,amount,payer,participants,created_by) values($1,'偽造',0,'合成',array['合成'],$2)",[id(340),id(301)]),e=>e.code==='42501');
  await assert.rejects(rows('update trip_expenses set created_by=$1 where id=$2',[id(301),expense[0].id]),e=>e.code==='42501');
  await assert.rejects(rows('update trip_expenses set trip_id=$1 where id=$2',[id(999),expense[0].id]),e=>e.code==='42501');
 });
 await db.exec(`insert into trip_expenses(id,trip_id,item_name,amount,payer,participants) values('${id(390)}','${id(340)}','合成歷史帳','0','原始文字',array['原始文字']);`);
 await as(201,async()=>assert.deepEqual(await rows("update trip_expenses set amount=10 where id=$1 returning id",[id(390)]),[]));
 assert.deepEqual((await rows('select created_by,payer,participants from trip_expenses where id=$1',[id(390)]))[0],{created_by:null,payer:'原始文字',participants:['原始文字']});
});
test('lifecycle and version: persistence matches travel/expenses locks; base_currency column grant works',async()=>{
 await as(201,async()=>{
  const before=(await rows('select version from trips where id=$1',[id(340)]))[0].version;
  await rows("update trips set base_currency='TWD' where id=$1",[id(340)]);
  assert.equal((await rows('select version from trips where id=$1',[id(340)]))[0].version,before+1);
  await assert.rejects(rows("update trips set lifecycle='archived' where id=$1",[id(340)]),e=>e.code==='42501');
 });
 for(const lifecycle of ['ongoing','completed','archived']) {
  await db.query('update trips set lifecycle=$1,manual_lifecycle=$1 where id=$2',[lifecycle,id(340)]);
  await as(203,async()=>{
   const facts=(await rows('select app_trip_authorization_facts($1) f',[id(340)]))[0].f;
   assert.equal(facts.lifecycle,lifecycle); assert.equal(facts.manualLifecycle,lifecycle); assert.ok(facts.version>1);
   assert.equal((await rows('select travel_can_edit($1) ok',[id(340)]))[0].ok,lifecycle==='ongoing');
   const insert=()=>rows("insert into trip_expenses(trip_id,item_name,amount,payer,participants) values($1,'合成狀態測試',0,'合成',array['合成'])",[id(340)]);
   if(lifecycle==='ongoing') await insert(); else await assert.rejects(insert(),e=>e.code==='42501');
   if(lifecycle!=='ongoing') assert.deepEqual(await rows('update trip_expenses set amount=amount where created_by=$1 returning id',[id(303)]),[]);
  });
 }
});
test('revocation and visibility: stale passenger links cannot grant access; limited/private projections',async()=>{
 await db.exec(`delete from trip_participants where trip_id='${id(340)}' and member_id='${id(304)}';`);
 await as(204,async()=>{
  assert.deepEqual(await rows('select * from flight_segments'),[]);
  assert.equal((await rows('select app_trip_authorization_facts($1) f',[id(340)]))[0].f,null);
 });
 for(const visibility of ['limited','private']) {
  await db.query('update trips set visibility=$1 where id=$2',[visibility,id(340)]);
  await as(205,async()=>{
   assert.equal((await rows('select * from app_trip_summaries()')).length,visibility==='limited'?1:0);
   assert.equal((await rows('select app_trip_shared_content($1) c',[id(340)]))[0].c,null);
  });
 }
});
test('anon denied all new policy tables and RPCs',async()=>{
 await as(null,async()=>{
  for(const table of ['trips','trip_expenses','flight_segments','flight_segment_passengers','lodging_stays','transport_segments']) await assert.rejects(rows(`select * from ${table}`),e=>e.code==='42501');
  for(const sql of ['select app_trip_summaries()','select app_trip_writable($1)','select travel_flight_read($1)']) await assert.rejects(rows(sql,sql.includes('$1')?[id(340)]:[]),e=>e.code==='42501');
 },'anon');
});

test('R12: photo author unknown/other denied; organizer deletion is audited',async()=>{
 await db.query("update trips set visibility='group_shared',lifecycle='planning',manual_lifecycle=null where id=$1",[id(340)]);
 const photo=(await as(203,()=>rows("insert into trip_photos(trip_id,day,url) values($1,1,'https://example.test/owned') returning id,created_by",[id(340)])))[0];
 assert.equal(photo.created_by,id(303));
 await as(202,async()=>assert.deepEqual(await rows('delete from trip_photos where id=$1 returning id',[photo.id]),[]));
 await db.query("insert into trip_photos(id,trip_id,day,url) values($1,$2,1,'https://example.test/history')",[id(413),id(340)]);
 await as(201,async()=>{
  assert.deepEqual(await rows('delete from trip_photos where id=$1 returning id',[id(413)]),[]);
  assert.equal((await rows('delete from trip_photos where id=$1 returning id',[photo.id])).length,1);
 });
 assert.equal((await rows("select * from audit_logs where action='photo.organizer_deleted' and target_id=$1",[photo.id])).length,1);
});

test('R12: actual DB authority prevents every R2 callback in photo deny cases',async()=>{
 await db.query("update trips set lifecycle='planning',manual_lifecycle=null where id=$1",[id(340)]);
 const photo=(await as(203,()=>rows("insert into trip_photos(trip_id,day,url,storage_path,is_storage) values($1::uuid,1,'','trips/'||$1::text||'/day1/demo.jpg',true) returning id",[id(340)])))[0];
 const unknownPhoto=(await rows("insert into trip_photos(trip_id,day,url) values($1,1,'https://example.test/unknown') returning id",[id(340)]))[0];
 let objectCalls=0;
 const client={
  rpc:async(name,args)=>{ try { return {data:(await rows(`select ${name}($1) value`,[args.p_photo]))[0].value,error:null}; } catch(error) {return {data:null,error};} },
  from:()=>{ let photoId; const q={delete:()=>q,eq:(_column,value)=>{photoId=value;return q;},select:async()=>{try{return {data:await rows('delete from trip_photos where id=$1 returning id',[photoId]),error:null};}catch(error){return {data:null,error};}}};return q; }
 };
 const remove=(photoId)=>deletePhoto(client,photoId,['trips/demo/day1/demo.jpg'],async()=>{objectCalls++;});
 for(const [actor,lifecycle,unknown] of [[202,'planning',false],[201,'planning',true],[203,'archived',false],[201,'archived',false]]) {
  await db.query('update trips set lifecycle=$1,manual_lifecycle=$1 where id=$2',[lifecycle,id(340)]);
  await as(actor,async()=>{assert.ok(await remove(unknown?unknownPhoto.id:photo.id));assert.equal(objectCalls,0,`${actor} ${lifecycle} unknown=${unknown}`);});
 }
 assert.equal((await rows('select id from trip_photos where id=$1',[photo.id])).length,1);
});

test('R12: spectator facts have only the authorization summary keys',async()=>{
 for(const visibility of ['limited','group_shared']) {
  await db.query('update trips set visibility=$1 where id=$2',[visibility,id(340)]);
  await as(205,async()=>{
   const f=(await rows('select app_trip_authorization_facts($1) f',[id(340)]))[0].f;
   assert.deepEqual(Object.keys(f).sort(),['id','groupId','visibility','organizerMemberId','participants'].sort());
   assert.equal(f.organizerMemberId,null); assert.deepEqual(f.participants,[]);
  });
 }
});

test('R12: closed lifecycle fences direct writes and definer publication; revocation survives',async()=>{
 await db.query("update trips set visibility='group_shared',lifecycle='planning',manual_lifecycle=null where id=$1",[id(340)]);
 await db.exec(`insert into trip_bucket_list(id,trip_id,category,title) values('${id(410)}','${id(340)}','attraction','合成地點');
 insert into trip_memos(id,trip_id,member_id,content) values('${id(411)}','${id(340)}','${id(301)}','合成筆記');
 insert into trip_photos(id,trip_id,day,url) values('${id(412)}','${id(340)}',1,'https://example.test/photo');`);
 for(const lifecycle of ['completed','archived']) {
  await db.query('update trips set lifecycle=$1,manual_lifecycle=$1 where id=$2',[lifecycle,id(340)]);
  for(const [table,pk,patch] of [['trips',340,"name='禁止'"],['trip_itinerary',350,"location='禁止'"],['trip_bucket_list',410,"title='禁止'"],['trip_memos',411,"content='禁止'"],['trip_expenses',390,'amount=5'],['trip_photos',412,"caption='禁止'"]]) {
   await as(201,async()=>{
    assert.deepEqual(await rows(`update ${table} set ${patch} where id=$1 returning id`,[id(pk)]),[],`${lifecycle} ${table} UPDATE`);
    if(['trip_itinerary','trip_bucket_list','trip_memos','trip_expenses'].includes(table)) await assert.rejects(rows(`delete from ${table} where id=$1 returning id`,[id(pk)]),e=>e.code==='42501');
    else assert.deepEqual(await rows(`delete from ${table} where id=$1 returning id`,[id(pk)]),[],`${lifecycle} ${table} DELETE`);
   });
  }
  await as(201,async()=>{
   await assert.rejects(rows("select app_publish_trip_item($1,'itinerary',$2,true)",[id(340),id(350)]),e=>e.code==='42501');
   await rows("select app_set_trip_visibility($1,'private',$2)",[id(340),(await rows('select version from trips where id=$1',[id(340)]))[0].version]);
   await assert.rejects(rows("select app_set_trip_visibility($1,'group_shared',$2)",[id(340),(await rows('select version from trips where id=$1',[id(340)]))[0].version]),e=>e.code==='42501');
   const addPhoto=()=>rows("insert into trip_photos(trip_id,day,url) values($1,1,'https://example.test/new')",[id(340)]);
   if(lifecycle==='completed') await addPhoto(); else await assert.rejects(addPhoto(),e=>e.code==='42501');
  });
 }
});

test('R12: per-table INSERT/UPDATE/DELETE matrix for completed and archived',async()=>{
 const cases=[
  ['trips',340,"name='禁止'", "insert into trips(name,start_date,group_id) values('合成新旅程','2027-01-01',$2)",false],
  ['trip_itinerary',350,"location='禁止'","insert into trip_itinerary(trip_id,day,location,item_type) values($1,1,'禁止','activity')"],
  ['trip_bucket_list',410,"title='禁止'","insert into trip_bucket_list(trip_id,category,title) values($1,'attraction','禁止')"],
  ['trip_memos',411,"content='禁止'","insert into trip_memos(trip_id,member_id,content) values($1,$2,'禁止')"],
  ['trip_journals',420,"content='禁止'","insert into trip_journals(trip_id,day,content) values($1,2,'禁止')"],
  ['trip_expenses',390,'amount=9',"insert into trip_expenses(trip_id,item_name,amount,payer,participants) values($1,'禁止',0,'合成',array['合成'])"],
  ['trip_photos',412,"caption='禁止'","insert into trip_photos(trip_id,day,url) values($1,1,'https://example.test/matrix')"],
  ['flight_segments',360,"flight_no='禁止'","insert into flight_segments(trip_id,dep_local,dep_tz,arr_local,arr_tz) values($1,'2027-01-01 08:00','UTC','2027-01-01 09:00','UTC')"],
  ['lodging_stays',370,"name='禁止'","insert into lodging_stays(trip_id,name,check_in_local,check_out_local,tz) values($1,'禁止','2027-01-01','2027-01-02','UTC')"],
  ['transport_segments',380,"mode='bus'","insert into transport_segments(trip_id,mode) values($1,'walk')"],
  ['wallet_items',421,"title='禁止'","insert into wallet_items(trip_id,category,title) values($1,'other','禁止')"],
 ];
 await db.query("insert into trip_journals(id,trip_id,day,content) values($1,$2,1,'合成日記')",[id(420),id(340)]);
 await db.query("insert into wallet_items(id,trip_id,category,title,created_by) values($1,$2,'other','合成票夾',$3)",[id(421),id(340),id(301)]);
 for(const lifecycle of ['completed','archived']) {
  await db.query('update trips set lifecycle=$1,manual_lifecycle=$1 where id=$2',[lifecycle,id(340)]);
  for(const [table,pk,patch,insert,checkInsert=true] of cases) await as(201,async()=>{
   const denied=async(sql,args)=>{ try { assert.deepEqual(await rows(sql,args),[],`${lifecycle} ${table}`); } catch(e) { if(e.code!=='42501') throw e; } };
   await denied(`update ${table} set ${patch} where id=$1 returning id`,[id(pk)]);
   await denied(`delete from ${table} where id=$1 returning id`,[id(pk)]);
   if(checkInsert) {
    // Parameterize only the placeholders actually used by this statement.
    const max=Math.max(...[...insert.matchAll(/\$(\d)/g)].map(m=>Number(m[1])));
    const args=[id(340),table==='trip_memos'?id(301):id(310),id(301)].slice(0,max);
    if(table==='trip_photos'&&lifecycle==='completed') await rows(insert,args);
    else await assert.rejects(rows(insert,args),e=>e.code==='42501',`${lifecycle} ${table} INSERT`);
   }
  });
 }
});

test('R12: travel links, private details and legacy private tables retain closed-state boundaries',async()=>{
 await db.query("insert into booking_private_details(id,owner_member_id,ref_type,ref_id,booking_code,shared_with) values($1,$2,'lodging_stay',$3,'SYNTHETIC',array[$4::uuid])",[id(422),id(301),id(370),id(303)]);
 await db.query("insert into trip_accommodations(id,trip_id,day,name) values($1,$2,1,'合成舊住宿')",[id(423),id(340)]);
 await db.query("insert into trip_member_ticket_status(id,itinerary_id,member_name) values($1,$2,'合成旅伴')",[id(424),id(350)]);
 await db.query('insert into wallet_item_holders values($1,$2)',[id(421),id(301)]);
 for(const lifecycle of ['completed','archived']) {
  await db.query('update trips set lifecycle=$1,manual_lifecycle=$1 where id=$2',[lifecycle,id(340)]);
  await as(201,async()=>{
   for(const [table,key,pk,patch,insert,args] of [
    ['flight_segment_passengers','segment_id',id(360),'member_id=member_id','insert into flight_segment_passengers values($1,$2)',[id(360),id(301)]],
    ['lodging_stay_members','stay_id',id(370),'member_id=member_id','insert into lodging_stay_members values($1,$2)',[id(370),id(301)]],
    ['wallet_item_holders','wallet_item_id',id(421),'member_id=member_id','insert into wallet_item_holders values($1,$2)',[id(421),id(303)]],
    ['trip_accommodations','id',id(423),"name='禁止'","insert into trip_accommodations(trip_id,day,name) values($1,2,'禁止')",[id(340)]],
    ['trip_member_ticket_status','id',id(424),'is_ready=true',"insert into trip_member_ticket_status(itinerary_id,member_name) values($1,'禁止')",[id(350)]]
   ]) {
    for(const sql of [`update ${table} set ${patch} where ${key}=$1 returning ${key}`,`delete from ${table} where ${key}=$1 returning ${key}`]) {
     try {assert.deepEqual(await rows(sql,[pk]),[]);}catch(e){if(e.code!=='42501')throw e;}
    }
    await assert.rejects(rows(insert,args),e=>e.code==='42501',`${lifecycle} ${table} INSERT`);
   }
   await assert.rejects(rows("insert into booking_private_details(owner_member_id,ref_type,ref_id) values($1,'lodging_stay',$2)",[id(301),id(370)]),e=>e.code==='42501');
   await assert.rejects(rows("update booking_private_details set booking_code='禁止' where id=$1",[id(422)]),e=>e.code==='42501');
   await assert.rejects(rows('delete from booking_private_details where id=$1',[id(422)]),e=>e.code==='42501');
   await rows("update booking_private_details set shared_with='{}' where id=$1",[id(422)]);
   await assert.rejects(rows('update booking_private_details set shared_with=array[$1::uuid] where id=$2',[id(303),id(422)]),e=>e.code==='42501');
  });
 }
 assert.equal((await rows('select booking_code from booking_private_details where id=$1',[id(422)]))[0].booking_code,'SYNTHETIC');
});

test('R12: finance settings are content and cannot bypass closure',async()=>{
 await db.query("update trips set lifecycle='planning',manual_lifecycle=null where id=$1",[id(340)]);
 await as(201,async()=>{
  await rows("insert into trip_fx_rates(trip_id,currency,rate_to_base,recorded_by) values($1,'KRW',1,$2)",[id(340),id(301)]);
  await rows("insert into trip_category_budgets(trip_id,category,currency,amount_minor) values($1,'food','KRW',100)",[id(340)]);
 });
 for(const lifecycle of ['completed','archived']) {
  await db.query('update trips set lifecycle=$1,manual_lifecycle=$1 where id=$2',[lifecycle,id(340)]);
  await as(201,async()=>{
   for(const [table,patch,insert] of [
    ['trip_fx_rates','rate_to_base=2',"insert into trip_fx_rates(trip_id,currency,rate_to_base,recorded_by) values($1,'USD',1,$2)"],
    ['trip_category_budgets','amount_minor=200',"insert into trip_category_budgets(trip_id,category,currency,amount_minor) values($1,'food','USD',100)"]]) {
    assert.deepEqual(await rows(`update ${table} set ${patch} where trip_id=$1 returning trip_id`,[id(340)]),[]);
    assert.deepEqual(await rows(`delete from ${table} where trip_id=$1 returning trip_id`,[id(340)]),[]);
    await assert.rejects(rows(insert,table==='trip_fx_rates'?[id(340),id(301)]:[id(340)]),e=>e.code==='42501');
   }
  });
 }
});

test('R12: server visibility CAS rejects stale version and keeps privacy reductions',async()=>{
 await db.query("update trips set lifecycle='planning',manual_lifecycle=null,visibility='group_shared' where id=$1",[id(340)]);
 const version=(await rows('select version from trips where id=$1',[id(340)]))[0].version;
 await as(201,async()=>{
  await rows("select app_set_trip_visibility($1,'limited',$2)",[id(340),version]);
  await assert.rejects(rows("select app_set_trip_visibility($1,'group_shared',$2)",[id(340),version]),e=>e.code==='40001');
 });
 assert.equal((await rows('select visibility from trips where id=$1',[id(340)]))[0].visibility,'limited');
});

test('R12: rollback legacy expenses remain author immutable and fail closed',async()=>{
 await db.query("update trips set legacy_eligible=true,legacy_group_edit=true,lifecycle='planning',manual_lifecycle=null where id=$1",[id(340)]);
 const own=await as(203,()=>rows("insert into trip_expenses(trip_id,item_name,amount,payer,participants) values($1,'合成回退帳',0,'合成',array['合成']) returning id",[id(340)]));
 await db.exec(await readFile('supabase/phase1/20261226001000_trip_lifecycle.rollback.sql','utf8'));
 for(const lifecycle of ['planning','completed','archived']) {
  await db.query('update trips set lifecycle=$1,manual_lifecycle=$1 where id=$2',[lifecycle,id(340)]);
  for(const actor of [201,203]) await as(actor,async()=>{
   for(const expense of [own[0].id,id(390)]) {
    assert.deepEqual(await rows('update trip_expenses set amount=5 where id=$1 returning id',[expense]),[]);
    await assert.rejects(rows('delete from trip_expenses where id=$1 returning id',[expense]),e=>e.code==='42501');
   }
  });
 }
 await assert.rejects(rows('update trip_expenses set created_by=$1 where id=$2',[id(301),own[0].id]),e=>e.code==='42501');
 assert.equal((await rows("select count(*)::int n from pg_trigger where tgname='phase1_expense_author'"))[0].n,1);
 await db.exec(await readFile('supabase/phase1/20261226001000_trip_lifecycle.sql','utf8'));
 await db.query("update trips set legacy_eligible=false,legacy_group_edit=false,lifecycle='planning',manual_lifecycle=null where id=$1",[id(340)]);
});

test('additive rollback preserves state and authors, restores closed new-trip expense policy; reapply works',async()=>{
 const before=await rows('select id,created_by,payer,participants from trip_expenses order by id');
 await db.exec(await readFile('supabase/phase1/20261226001000_trip_lifecycle.rollback.sql','utf8'));
 assert.deepEqual(await rows('select id,created_by,payer,participants from trip_expenses order by id'),before);
 await as(203,()=>assert.rejects(rows("insert into trip_expenses(trip_id,item_name,amount,payer,participants) values($1,'合成回退測試',0,'合成',array['合成'])",[id(340)]),e=>e.code==='42501'));
 await db.exec(await readFile('supabase/phase1/20261226001000_trip_lifecycle.sql','utf8'));
 await db.query("update trips set lifecycle='planning',manual_lifecycle=null where id=$1",[id(340)]);
 await as(203,async()=>{
  const expense=await rows("insert into trip_expenses(trip_id,item_name,amount,payer,participants) values($1,'合成重套測試',0,'合成',array['合成']) returning created_by",[id(340)]);
  assert.equal(expense[0].created_by,id(303));
 });
});

test('R12: Phase 1 lifecycle fence works before optional Phase 2 travel is installed',async()=>{
 const standalone=await stagingDatabase();
 try {
  const layer=await loadLayer('upgrade');
  for(const file of layer.files) {
   if(file.path.startsWith('supabase/phase2/')||file.path.startsWith('supabase/phase3/')||file.path.startsWith('supabase/phase4/')) continue;
   await standalone.exec(await fileSql(file));
  }
  await standalone.exec(`insert into auth.users(id,email) values('${id(501)}','standalone@example.test');
   insert into trip_members(id,nickname,user_id,status) values('${id(601)}','合成獨立主辦','${id(501)}','active');
   insert into trip_members(id,nickname,status) values('${id(602)}','合成另一作者','unbound');
   insert into groups(id,name) values('${id(610)}','合成獨立群組');
   insert into group_members(group_id,member_id) values('${id(610)}','${id(601)}');
   insert into trips(id,name,group_id,organizer_member_id,start_date) values('${id(640)}','合成獨立旅程','${id(610)}','${id(601)}','2027-01-01');
   -- Remove non-cascading participant links in this synthetic fixture only.
   delete from trip_participants where trip_id='${id(640)}';
   insert into trip_photos(id,trip_id,day,url,created_by) values('${id(650)}','${id(640)}',1,'https://example.test/other-photo','${id(602)}');`);
  await standalone.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(501)})]);
  await standalone.exec('set role authenticated');
  await standalone.query("insert into trip_itinerary(trip_id,day,location,item_type) values($1,1,'合成獨立站','activity')",[id(640)]);
  assert.equal((await standalone.query('select id from trip_itinerary')).rows.length,1);
  await standalone.query("insert into trip_photos(trip_id,day,url) values($1,1,'https://example.test/own-photo')",[id(640)]);
  assert.equal((await standalone.query('delete from trips where id=$1 returning id',[id(640)])).rows.length,1);
  assert.deepEqual((await standalone.query('select id from trip_itinerary')).rows,[]);
  assert.deepEqual((await standalone.query('select id from trip_photos')).rows,[]);
  await standalone.exec('reset role');
  assert.equal((await standalone.query("select count(*)::int n from audit_logs where action='photo.organizer_deleted' and target_id=$1",[id(650)])).rows[0].n,1);
  await standalone.exec(`insert into trips(id,name,group_id,organizer_member_id,start_date) values('${id(641)}','合成未知作者保護','${id(610)}','${id(601)}','2027-01-01');
   delete from trip_participants where trip_id='${id(641)}';
   insert into trip_photos(trip_id,day,url) values('${id(641)}',1,'https://example.test/unknown-author');`);
  await standalone.exec('set role authenticated');
  await assert.rejects(standalone.query('delete from trips where id=$1 returning id',[id(641)]),e=>e.code==='42501');
  assert.equal((await standalone.query('select id from trips where id=$1',[id(641)])).rows.length,1);
  assert.equal((await standalone.query('select id from trip_photos where trip_id=$1',[id(641)])).rows.length,1);
 } finally {await standalone.close();}
});
