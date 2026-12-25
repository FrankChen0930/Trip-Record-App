import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { bootstrap } from './bootstrap.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db;
const rows=async(sql,args=[]) => (await db.query(sql,args)).rows;
async function as(user,fn,role='authenticated') {
 await db.exec(`set role ${role}`);
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user?id(user):null})]);
 try{return await fn();}finally{await db.exec('reset role');}
}
const tables=['flight_segments','flight_segment_passengers','lodging_stays','lodging_stay_members','transport_segments','wallet_items','wallet_item_holders','booking_private_details'];
before(async()=>{
 db=await bootstrap({extensions:{pgcrypto}});
 await db.exec(`create table auth.identities(user_id uuid,provider text,identity_data jsonb);
 create or replace function auth.uid() returns uuid language sql stable as $$ select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid $$;
 grant usage on schema public,auth to authenticated,anon;
 insert into auth.users(id,email) values('${id(3)}','travel-other@example.test');
 update trip_members set user_id='${id(3)}' where id='${id(23)}';`);
 await db.exec(await readFile('supabase/hotfix/20261225000100_hotfix_rls.sql','utf8'));
 await db.exec(await readFile('supabase/phase1/20261226000100_phase1_membership.sql','utf8'));
 await db.exec(`insert into trip_participants(trip_id,member_id,kind) values('${id(40)}','${id(21)}','group_member'),('${id(40)}','${id(23)}','cross_group');`);
 await db.exec(await readFile('supabase/phase2/20261226000300_travel_bookings.sql','utf8'));
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(2)})]);
 await db.exec(`insert into flight_segments(id,trip_id,flight_no,dep_local,dep_tz,arr_local,arr_tz,created_by) values
 ('${id(801)}','${id(40)}','DEMO101','2027-01-16 08:00','Asia/Taipei','2027-01-16 11:30','Asia/Seoul','${id(21)}'),
 ('${id(802)}','${id(41)}','DEMO202','2027-01-16 08:00','Asia/Taipei','2027-01-16 11:30','Asia/Seoul','${id(22)}');
 insert into lodging_stays(id,trip_id,name,check_in_local,check_out_local,tz) values
 ('${id(830)}','${id(40)}','合成旅店甲','2027-01-16 15:00','2027-01-18 11:00','Asia/Seoul'),
 ('${id(831)}','${id(41)}','合成旅店乙','2027-01-16 15:00','2027-01-18 11:00','Asia/Seoul');
 insert into lodging_stay_members values('${id(830)}','${id(21)}'),('${id(831)}','${id(22)}');
 insert into flight_segment_passengers values('${id(801)}','${id(21)}'),('${id(802)}','${id(22)}');
 insert into transport_segments(id,trip_id,mode) values('${id(840)}','${id(40)}','train'),('${id(841)}','${id(41)}','walk');
 insert into wallet_items(id,trip_id,category,title,created_by) values
 ('${id(810)}','${id(40)}','flight','合成航空票券','${id(21)}'),
 ('${id(811)}','${id(41)}','ticket','另一群組票券','${id(22)}');
 insert into wallet_item_holders values('${id(810)}','${id(21)}'),('${id(811)}','${id(22)}');
 insert into booking_private_details(id,owner_member_id,ref_type,ref_id,booking_code) values
 ('${id(820)}','${id(21)}','wallet_item','${id(810)}','DEMO-PRIVATE'),
 ('${id(821)}','${id(21)}','flight_segment','${id(801)}','DEMO-SHARED');`);
});
after(async()=>{await db?.close();});
test('anon denied every travel table and helper',async()=>{
 await as(null,async()=>{
   for(const t of tables) await assert.rejects(db.query(`select * from ${t}`),e=>e.code==='42501');
   await assert.rejects(db.query('select * from travel_preparation_status'),e=>e.code==='42501');
   await assert.rejects(db.query('select travel_can_read($1)',[id(40)]),e=>e.code==='42501');
 },'anon');
});
test('same-trip non-holder cannot read ticket rows or private details, admin gets no bypass',async()=>{
 for(const user of [3,1]) await as(user,async()=>{
   assert.equal((await rows('select * from wallet_items where id=$1',[id(810)])).length,0);
   assert.equal((await rows('select * from booking_private_details')).length,0);
   assert.equal((await rows('select * from wallet_item_holders where wallet_item_id=$1',[id(810)])).length,0);
   await assert.rejects(db.query('insert into wallet_item_holders values($1,$2)',[id(810),id(user===1?20:23)]),e=>e.code==='42501');
 });
});
test('owner can open private data; explicit sharing of a flight never shares ticket rows or grants writes',async()=>{
 await as(2,async()=>{
   assert.equal((await rows('select * from booking_private_details')).length,2);
   await rows('update booking_private_details set shared_with=$1 where id=$2',[[id(23)],id(821)]);
 });
 await as(3,async()=>{
   assert.deepEqual((await rows('select id from booking_private_details')).map(r=>r.id),[id(821)]);
   assert.equal((await rows('update booking_private_details set booking_code=$1 where id=$2 returning id',['blocked',id(821)])).length,0);
   assert.equal((await rows('select * from wallet_items')).length,0);
 });
 await as(2,async()=>{await rows("update booking_private_details set shared_with='{}' where id=$1",[id(821)]);});
 await as(3,async()=>assert.equal((await rows('select * from booking_private_details')).length,0));
});
test('cross-group public and private isolation, references and writes',async()=>{
 await as(2,async()=>{
   assert.deepEqual((await rows('select id from flight_segments')).map(r=>r.id),[id(801)]);
   assert.equal((await rows('select * from wallet_items where trip_id=$1',[id(41)])).length,0);
   for(const [table,key,foreign] of [['lodging_stays','trip_id',41],['transport_segments','trip_id',41],['flight_segment_passengers','segment_id',802],['lodging_stay_members','stay_id',831]]) {
     assert.equal((await rows(`select * from ${table} where ${key}=$1`,[id(foreign)])).length,0,table);
   }
   assert.equal((await rows("select travel_ref_trip('flight_segment',$1) trip",[id(802)]))[0].trip,null);
   await assert.rejects(db.query("insert into transport_segments(trip_id,mode) values($1,'walk')",[id(41)]),e=>e.code==='42501');
   await assert.rejects(db.query("insert into booking_private_details(ref_type,ref_id) values('flight_segment',$1)",[id(802)]));
   await assert.rejects(db.query('update flight_segments set id=$1 where id=$2',[id(899),id(801)]),e=>e.code==='42501');
   await assert.rejects(db.query('update flight_segments set trip_id=$1 where id=$2',[id(41),id(801)]));
   await assert.rejects(db.query("insert into wallet_items(trip_id,category,title,ref_type,ref_id) values($1,'flight','blocked','flight_segment',$2)",[id(40),id(802)]));
 });
});
test('version conditional update: first wins, stale version affects zero rows',async()=>{
 await as(2,async()=>{
   const first=await rows("update flight_segments set notes='first edit',version=2 where id=$1 and version=1 returning version",[id(801)]);
   assert.deepEqual(first,[{version:2}]);
   assert.deepEqual(await rows("update flight_segments set notes='stale edit',version=2 where id=$1 and version=1 returning id",[id(801)]),[]);
   assert.equal((await rows('select notes from flight_segments where id=$1',[id(801)]))[0].notes,'first edit');
 });
});
test('organizer sees status projection only, no title, id, URLs or ticket content',async()=>{
 // Simulate the separately reviewed Phase 1 organizer field, NOT a production claim.
 // organizer_member_id comes from the actual Phase 1 draft loaded above.
 await db.query('update trips set organizer_member_id=$1 where id=$2',[id(23),id(40)]);
 await as(3,async()=>{
   const status=await rows('select * from travel_preparation_status');
   assert.equal(status.length,1);
   assert.deepEqual(Object.keys(status[0]).sort(),['trip_id','member_id','category','reservation_status','payment_status','ticket_status'].sort());
   assert.equal((await rows('select * from wallet_items')).length,0);
   assert.equal((await rows('select * from booking_private_details')).length,0);
 });
});
test('phase1 participant helper narrows writes; validation rejects invalid timezone and reverse duration',async()=>{
 await as(2,async()=>{
  await assert.rejects(db.query("insert into flight_segments(trip_id,dep_local,dep_tz,arr_local,arr_tz) values($1,'2027-01-16 08:00','Invalid/Zone','2027-01-16 10:00','Asia/Seoul')",[id(40)]),e=>e.code==='23514');
  await assert.rejects(db.query("insert into flight_segments(trip_id,dep_local,dep_tz,arr_local,arr_tz) values($1,'2027-01-16 08:00','Asia/Taipei','2027-01-16 08:00','Asia/Seoul')",[id(40)]),e=>e.code==='23514');
  assert.equal((await rows("insert into transport_segments(trip_id,mode) values($1,'walk') returning mode",[id(40)]))[0].mode,'walk');
 });
 await db.exec(`delete from trip_participants where trip_id='${id(40)}' and member_id='${id(21)}';
 update trips set legacy_group_edit=false where id='${id(40)}';`);
 await as(2,async()=>{
   assert.equal((await rows('update flight_segments set notes=notes returning id')).length,0);
   assert.equal((await rows('select * from flight_segments')).length,0,'observer cannot read passenger-only flights');
   assert.equal((await rows('select * from wallet_items')).length,0,'observer cannot retain ticket access through a holder link');
   assert.equal((await rows('select * from booking_private_details')).length,0,'observer cannot retain owner/grant access');
   await assert.rejects(db.query("insert into transport_segments(trip_id,mode) values($1,'walk')",[id(40)]),e=>e.code==='42501');
 });
 await db.exec(`insert into trip_participants(trip_id,member_id,kind) values('${id(40)}','${id(21)}','group_member');
 update trips set legacy_group_edit=true where id='${id(40)}';`);
});
test('manual lifecycle locks writes while retaining organizer status and private reads',async()=>{
 await db.exec("alter table trips add column lifecycle text default 'planning', add column manual_lifecycle text");
 await as(2,()=>rows('update booking_private_details set shared_with=$1 where id=$2',[[id(23)],id(821)]));
 await db.query("update trips set manual_lifecycle='archived' where id=$1",[id(40)]);
 await as(2,async()=>{
   assert.equal((await rows('select * from booking_private_details')).length,2);
   assert.equal((await rows('update flight_segments set notes=notes returning id')).length,0);
   await assert.rejects(db.query("insert into transport_segments(trip_id,mode) values($1,'walk')",[id(40)]),e=>e.code==='42501');
   await rows("update booking_private_details set shared_with='{}' where id=$1",[id(821)]);
   await assert.rejects(db.query('update booking_private_details set shared_with=$1 where id=$2',[[id(23)],id(821)]),e=>e.code==='42501');
   await assert.rejects(db.query("update booking_private_details set seat='DEMO' where id=$1",[id(821)]),e=>e.code==='42501');
 });
 await as(3,async()=>{
   assert.equal((await rows('select * from travel_preparation_status')).length,1);
   assert.equal((await rows('select * from booking_private_details')).length,0);
 });
 await db.query('update trips set manual_lifecycle=null where id=$1',[id(40)]);
});
test('rollback leaves the legacy accommodation table and hotfix guards intact',async()=>{
 const before=await rows('select * from trip_accommodations order by id');
 await db.exec(await readFile('supabase/phase2/20261226000300_travel_bookings.rollback.sql','utf8'));
 assert.deepEqual(await rows('select * from trip_accommodations order by id'),before);
 await as(null,()=>assert.rejects(db.query('select * from trip_accommodations'),e=>e.code==='42501'),'anon');
});
