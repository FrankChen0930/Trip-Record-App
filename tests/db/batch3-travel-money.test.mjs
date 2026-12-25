import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stagingDatabase } from './staging-bootstrap.mjs';
import { loadLayer,fileSql } from '../../scripts/staging/common.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db,flight,stay,wallet;
const rows=async(sql,args=[]) => (await db.query(sql,args)).rows;
async function as(n,fn,role='authenticated') {
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(n)})]);
 await db.exec(`set role ${role}`);try{return await fn();}finally{await db.exec('reset role');}
}
const save=(kind,input,members=[id(301)],row=null)=>rows('select app_save_travel_booking($1,$2,$3,$4,$5) r',[kind,row?.id??null,row?.version??null,{trip_id:id(340),...input},members]).then(r=>r[0].r);
const payment=(event=500,amount=30000,currency='KRW',fx=null)=>rows("select app_record_booking_payment($1,$2,'wallet_item',$3,'deposit',$4,$5,100000,$6,$7,$8) id",[id(event),id(340),wallet.id,amount,currency,id(301),[id(301),id(309)],fx]);
before(async()=>{
 db=await stagingDatabase();for(const f of (await loadLayer('upgrade')).files) await db.exec(await fileSql(f));
 for(const n of [201,202,203]) {
  await db.query('insert into auth.users(id,email) values($1,$2)',[id(n),`batch3-${n}@example.test`]);
  await db.query("insert into trip_members(id,nickname,user_id,status) values($1,$2,$3,'active')",[id(n+100),`合成旅伴${n}`,id(n)]);
 }
 await db.exec(`insert into trip_members(id,nickname,status) values('${id(309)}','合成未綁定','unbound');
 insert into groups(id,name) values('${id(310)}','合成旅行圈');
 insert into group_members(group_id,member_id) values('${id(310)}','${id(301)}'),('${id(310)}','${id(302)}'),('${id(310)}','${id(303)}');`);
 await as(201,()=>rows("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成五天四夜',$2,'2027-01-16','2027-01-20')",[id(340),id(310)]));
 await db.exec(`insert into trip_participants(trip_id,member_id,kind) values('${id(340)}','${id(302)}','group_member'),('${id(340)}','${id(309)}','unbound');`);
});
after(async()=>{await db?.close();});
test('B10/B08 atomic flight, own passengers only, 150 minutes and single fixed ID',async()=>{
 flight=await as(201,()=>save('flight',{flight_no:'DEMO101',dep_local:'2027-01-16T08:00',dep_tz:'Asia/Taipei',arr_local:'2027-01-16T11:30',arr_tz:'Asia/Seoul'},[id(301),id(302)]));
 await as(201,async()=>{
  assert.equal((await rows("select extract(epoch from ((arr_local at time zone arr_tz)-(dep_local at time zone dep_tz)))/60 minutes from flight_segments"))[0].minutes,'150.0000000000000000');
  assert.deepEqual((await rows('select member_id from flight_segment_passengers')).map(r=>r.member_id),[id(301)]);
  await assert.rejects(save('flight',{flight_no:'不應保存',dep_local:'2027-01-16T08:00',dep_tz:'Asia/Taipei',arr_local:'2027-01-16T11:30',arr_tz:'Asia/Seoul'},[id(999)]),e=>e.code==='23514');
 });
 assert.equal((await rows('select * from flight_segments')).length,1);
 assert.deepEqual((await rows('select ref_id from travel_timeline_refs')).map(r=>r.ref_id),[flight.id]);
 await as(203,async()=>{assert.deepEqual(await rows('select * from flight_segments'),[]);assert.deepEqual(await rows('select * from travel_timeline_refs'),[]);});
});
test('B11 two multi-night stays; replace/remove members, CAS and failed write roll back together',async()=>{
 stay=await as(201,()=>save('stay',{name:'合成旅館甲',check_in_local:'2027-01-16T15:00',check_out_local:'2027-01-18T11:00',tz:'Asia/Seoul'},[id(301),id(302)]));
 await as(201,()=>save('stay',{name:'合成旅館乙',check_in_local:'2027-01-18T15:00',check_out_local:'2027-01-20T11:00',tz:'Asia/Seoul'},[id(301),id(302)]));
 const original=stay;
 stay=await as(201,()=>save('stay',{name:'合成已更換名單'},[id(302)],stay));
 assert.deepEqual((await rows('select member_id from lodging_stay_members where stay_id=$1',[stay.id])).map(r=>r.member_id),[id(302)]);
 await as(201,async()=>{
  await assert.rejects(save('stay',{name:'舊版本'},[],original),e=>e.code==='40001');
  await assert.rejects(save('stay',{check_out_local:'2027-01-15T11:00'},[],stay),e=>e.code==='23514');
 });
 assert.equal((await rows('select name from lodging_stays where id=$1',[stay.id]))[0].name,'合成已更換名單');
 assert.equal((await rows('select * from lodging_stay_members where stay_id=$1',[stay.id])).length,1);
 // Inject a relation-write failure AFTER the parent UPDATE and link DELETE.
 await db.exec(`create function public.batch3_reject_link() returns trigger language plpgsql as $$begin raise exception 'SYNTHETIC_LINK_FAILURE' using errcode='23514'; end$$;
 create trigger batch3_reject_link before insert on lodging_stay_members for each row execute function public.batch3_reject_link();`);
 try {
  await as(201,()=>assert.rejects(save('stay',{name:'不可部分保存'},[id(301)],stay),e=>e.code==='23514'));
  assert.equal((await rows('select name,version from lodging_stays where id=$1',[stay.id]))[0].name,stay.name);
  assert.deepEqual((await rows('select member_id from lodging_stay_members where stay_id=$1',[stay.id])).map(r=>r.member_id),[id(302)]);
 } finally {await db.exec('drop trigger batch3_reject_link on lodging_stay_members;drop function public.batch3_reject_link();');}
 assert.equal((await rows("select sum(check_out_local::date-check_in_local::date) nights from lodging_stays"))[0].nights,4);
});
test('B13 owner/explicit grant only; organizer projection exposes statuses only',async()=>{
 wallet=await as(202,()=>save('wallet',{title:'合成本人票',category:'ticket',use_local:'2027-01-16T14:00',tz:'Asia/Seoul',reservation_status:'reserved',ticket_status:'received'},[id(302)]));
 await as(202,()=>rows("insert into booking_private_details(ref_type,ref_id,seat,booking_code) values('wallet_item',$1,'12A','DEMO-ONLY')",[wallet.id]));
 await as(201,async()=>{
  assert.deepEqual(await rows('select * from wallet_items'),[]);assert.deepEqual(await rows('select * from booking_private_details'),[]);
  assert.deepEqual(Object.keys((await rows('select * from travel_preparation_status'))[0]).sort(),['trip_id','member_id','category','reservation_status','payment_status','ticket_status'].sort());
 });
 await as(202,()=>rows('update booking_private_details set shared_with=$1',[[id(301)]]));
 await as(201,async()=>assert.equal((await rows('select seat from booking_private_details'))[0].seat,'12A'));
 await as(202,()=>rows("update booking_private_details set shared_with='{}'"));
 await as(201,async()=>assert.deepEqual(await rows('select * from booking_private_details'),[]));
 // Independent booking used by the payment owner.
 wallet=await as(201,()=>save('wallet',{title:'合成付款票',category:'ticket'},[id(301)]));
});
test('B09 reject actual zero, paid persists; accept twice exactly one expense with unbound split and snapshot',async()=>{
 await as(201,async()=>{
  await assert.rejects(rows('insert into booking_payment_events default values'),e=>e.code==='42501');
  await payment(); await payment();
  await rows("select app_decide_booking_payment($1,'reject')",[id(500)]);
  assert.equal((await rows('select * from trip_expenses')).length,0);
  assert.equal((await rows('select amount_minor from booking_payment_events'))[0].amount_minor,30000);
  const one=(await rows("select app_decide_booking_payment($1,'accept') id",[id(500)]))[0].id;
  assert.equal((await rows("select app_decide_booking_payment($1,'accept') id",[id(500)]))[0].id,one);
  const exp=(await rows('select * from trip_expenses'))[0];
  assert.equal(exp.amount_minor,30000);assert.equal(exp.currency,'KRW');assert.equal(exp.created_by,id(301));assert.deepEqual(exp.participants,[id(301),id(309)]);assert.equal(exp.payer,id(301));
  assert.equal((await rows('select total_minor-amount_minor pending from booking_payment_events'))[0].pending,70000);
  await assert.rejects(rows("select app_decide_booking_payment($1,'reject')",[id(500)]),e=>e.code==='23514');
  await assert.rejects(rows('delete from trip_expenses where id=$1',[one]),e=>e.code==='42501');
  await payment(501,1000,'TWD',1); await rows("select app_decide_booking_payment($1,'accept')",[id(501)]);
  assert.equal((await rows('select fx_source from trip_expenses where payment_event_id=$1',[id(501)]))[0].fx_source,'manual');
 });
 await as(202,async()=>{assert.deepEqual(await rows('update trip_expenses set amount=1 returning id'),[]);await assert.rejects(rows("select app_decide_booking_payment($1,'accept')",[id(500)]),e=>e.code==='42501');});
});
test('B13 cancellation retains payments/expenses; revoked/spectator/anon cannot write RPCs; lifecycle fences',async()=>{
 await as(201,()=>save('wallet',{reservation_status:'cancelled'},[id(301)],wallet));
 assert.equal((await rows('select * from trip_expenses')).length,2);
 await as(203,async()=>{assert.deepEqual(await rows('select * from booking_payment_events'),[]);await assert.rejects(save('stay',{name:'禁止'},[]),e=>e.code==='42501');});
 await as(201,()=>assert.rejects(rows("select app_decide_booking_payment($1,'accept')",[id(500)]),e=>e.code==='42501'),'anon');
 await db.exec(`update trips set lifecycle='archived' where id='${id(340)}'`);
 await as(201,()=>assert.rejects(payment(502),e=>e.code==='42501'));
});
test('rollback leaves existing orders, legacy rows, payments and expenses readable; revokes RPC execution',async()=>{
 const count=(await rows('select * from trip_expenses')).length;
 const payments=await rows('select * from booking_payment_events order by id');
 const links=await rows('select id,payment_event_id from trip_expenses order by id');
 await db.exec(await readFile('supabase/phase2/20261226000500_travel_money.rollback.sql','utf8'));
 assert.equal((await rows('select * from trip_expenses')).length,count);
 assert.equal((await rows('select * from flight_segments')).length,1);
 assert.deepEqual(await rows('select * from booking_payment_events order by id'),payments);
 assert.deepEqual(await rows('select id,payment_event_id from trip_expenses order by id'),links);
 assert.equal((await rows("select has_function_privilege('authenticated','public.app_decide_booking_payment(uuid,text)','EXECUTE') allowed"))[0].allowed,false);
 await as(201,()=>assert.rejects(rows("select app_decide_booking_payment($1,'accept')",[id(500)]),e=>e.code==='42501'));
});
