import {before,after,test} from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {stagingDatabase} from './staging-bootstrap.mjs';import {loadLayer,fileSql} from '../../scripts/staging/common.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db;const rows=async(q,a=[]) => (await db.query(q,a)).rows;
async function as(n,fn,role='authenticated'){await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(n)})]);await db.exec(`set role ${role}`);try{return await fn();}finally{await db.exec('reset role');}}
const rpc=(name,args)=>rows(`select ${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) r`,args).then(r=>r[0].r);
const version=()=>rows('select version from trips where id=$1',[id(740)]).then(r=>r[0].version);
const transition=async(action,reason='合成狀態調整',v)=>as(601,()=>rpc('app_transition_trip',[id(740),action,v,reason]));
before(async()=>{
 db=await stagingDatabase();for(const f of (await loadLayer('upgrade')).files)await db.exec(await fileSql(f));
 for(const n of [601,602,603]){await db.query('insert into auth.users(id,email) values($1,$2)',[id(n),`records-${n}@example.test`]);await db.query("insert into trip_members(id,nickname,user_id,status) values($1,$2,$3,'active')",[id(n+100),`合成旅伴${n}`,id(n)]);}
 await db.exec(`insert into groups(id,name) values('${id(710)}','合成旅行圈');insert into group_members(group_id,member_id) values('${id(710)}','${id(701)}'),('${id(710)}','${id(702)}'),('${id(710)}','${id(703)}');`);
 await as(601,()=>rows("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成紀錄旅程',$2,'2020-01-01','2020-01-03')",[id(740),id(710)]));
 await db.exec(`insert into trip_participants(trip_id,member_id,kind) values('${id(740)}','${id(702)}','group_member');`);
 for(let n=751;n<=753;n++)await as(601,()=>rows("insert into trip_itinerary(id,trip_id,day,location,item_type,lat,lng) values($1,$2,1,$3,'activity',37,127)",[id(n),id(740),n===753?'合成略過站':'合成同一地點']));
 await db.query("insert into trip_plans(id,trip_id,name) values($1,$2,'合成未採用方案')",[id(790),id(740)]);
 await db.query("insert into trip_itinerary(id,trip_id,day,location,item_type,plan_id) values($1,$2,1,'合成未採用站','activity',$3)",[id(791),id(740),id(790)]);
 await db.exec('create schema app_local;revoke all on schema app_local from public,anon,authenticated');await db.exec(await readFile('scripts/local/media.sql','utf8'));
});
after(async()=>{await db?.close();});
test('B04 default everyone, per-member split/skip, own actual visits, same place twice and idempotent correction',async()=>{
 await as(601,async()=>{
  assert.deepEqual(await rows('select * from activity_participation'),[]);
  await assert.rejects(rpc('app_set_activity_participation',[id(740),id(791),false,'未採用']),e=>e.code==='23514');
  await rpc('app_set_activity_participation',[id(740),id(753),true,'乙組']);
  assert.equal(await rpc('app_confirm_day',[id(740),1,'2020-01-01']),2);
  assert.equal(await rpc('app_confirm_day',[id(740),1,'2020-01-01']),0);
  let visits=await rows('select * from actual_visits');assert.equal(visits.length,2);assert.equal(new Set(visits.map(v=>v.place_key)).size,1);
  await rpc('app_save_visit',[id(740),visits[0].id,'2020-01-02','合成個人更正',null,null,5]);
  await rpc('app_set_activity_participation',[id(740),visits[0].itinerary_id,true,'個人更正']);
  await rpc('app_confirm_day',[id(740),1,'2020-01-01']);
  visits=await rows('select * from actual_visits');assert.equal(visits.find(v=>v.corrected).private_rating,5);
  await rpc('app_save_visit',[id(740),id(760),'2020-01-01','合成臨時站',null,null,null]);await rpc('app_save_visit',[id(740),id(760),'2020-01-01','合成臨時站',null,null,null]);
  assert.equal((await rows('select * from actual_visits')).length,3);
 });
 await as(602,async()=>{assert.deepEqual(await rows('select * from actual_visits'),[]);assert.equal(await rpc('app_confirm_day',[id(740),1,'2020-01-01']),3);await assert.rejects(rpc('app_save_visit',[id(740),id(760),'2020-01-01','不可更正他人',null,null,null]),e=>e.code==='42501');});
 assert.equal((await rows('select * from trip_itinerary')).length,4);
});
test('A10 endpoint zones validated with CAS; automatic planning/ongoing/wrap-up; no global fence bypass',async()=>{
 await as(601,async()=>{
  const v=await version();await rpc('app_set_trip_timezones',[id(740),v,'Asia/Seoul','America/Los_Angeles','合成時區設定']);
  await assert.rejects(rpc('app_set_trip_timezones',[id(740),v,'Asia/Seoul','Asia/Seoul','合成舊版本']),e=>e.code==='40001');
  await assert.rejects(rpc('app_set_trip_timezones',[id(740),await version(),'invalid/demo','Asia/Seoul','合成無效時區']),e=>e.code==='23514');
 });
 for(const [start,end,state] of [[1,2,'planning'],[-1,1,'ongoing'],[-3,-2,'wrap_up']]){
  await db.query("update trips set start_date=(now() at time zone 'Asia/Seoul')::date+$1::int,end_date=(now() at time zone 'America/Los_Angeles')::date+$2::int where id=$3",[start,end,id(740)]);
  assert.equal(await as(601,()=>rpc('app_effective_lifecycle',[id(740)])),state);
 }
 await db.query("update trips set start_date='2020-01-01',end_date='2020-01-03' where id=$1",[id(740)]);
 await db.exec('update app_phase1.state set active=false');
 try{await as(601,async()=>{assert.deepEqual(await rows('select * from actual_visits'),[]);await assert.rejects(rpc('app_confirm_day',[id(740),1,'2020-01-01']),e=>e.code==='42501');});}finally{await db.exec('update app_phase1.state set active=true');}
});
test('A10 date-derived wrap-up, CAS, reason, participant denial and immutable transactional audit',async()=>{
 assert.equal(await as(601,()=>rpc('app_effective_lifecycle',[id(740)])),'wrap_up');
 const v=await version();await transition('refresh','',v);
 assert.equal((await rows('select lifecycle from trips'))[0].lifecycle,'wrap_up');
 await assert.rejects(transition('complete','合成原因',v),e=>e.code==='40001');
 const next=await version();await assert.rejects(transition('complete',' ',next),e=>e.code==='23514');
 await as(602,()=>assert.rejects(rpc('app_transition_trip',[id(740),'complete',next,'無權完成']),e=>e.code==='42501'));
 const events=await rows('select * from trip_lifecycle_events');assert.equal(events.length,1);
 await as(601,()=>assert.rejects(rows('delete from trip_lifecycle_events'),e=>e.code==='42501'));
 assert.equal((await rows('select * from app_record.transitions')).length,0);
});
test('settlement atomic stable key and invalid/revoked caller; same currency stored exactly once',async()=>{
 await as(601,async()=>{
  const args=[id(770),id(740),id(702),30000,'KRW'];const one=await rpc('app_settle_transfer',args);assert.equal(await rpc('app_settle_transfer',args),one);
  await assert.rejects(rpc('app_settle_transfer',[...args.slice(0,3),30001,'KRW']),e=>e.code==='23514');
  await assert.rejects(rpc('app_settle_transfer',[id(771),id(740),id(999),100,'KRW']),e=>e.code==='23514');
 });
 assert.equal((await rows('select * from trip_expenses')).length,1);assert.equal((await rows('select amount_minor from trip_expenses'))[0].amount_minor,30000);
 await as(603,()=>assert.rejects(rpc('app_settle_transfer',[id(772),id(740),id(702),100,'KRW']),e=>e.code==='42501'));
 // Fail after insert, before audit completion: expense and audit must roll back together.
 await db.exec(`create function public.reject_record_audit() returns trigger language plpgsql as $$begin if new.action='settlement.created' then raise exception 'SYNTHETIC_AUDIT_FAILURE';end if;return new;end$$;create trigger reject_record_audit before insert on audit_logs for each row execute function public.reject_record_audit()`);
 try{await as(601,()=>assert.rejects(rpc('app_settle_transfer',[id(773),id(740),id(702),100,'KRW'])));assert.equal((await rows('select * from trip_expenses')).length,1);}finally{await db.exec('drop trigger reject_record_audit on audit_logs;drop function public.reject_record_audit()');}
});
test('completed blocks all common content/expenses but permits authorized LOCAL ONLY photos',async()=>{
 await transition('complete','帳務確認完成',await version());
 const path=`trips/${id(740)}/day1/${id(701)}_${id(780)}.png`;
 await as(601,async()=>{
  for(const kind of ['trips','trip_expenses','trip_itinerary','actual_visits','activity_participation','wallet_items','lodging_stays','flight_segments','trip_plans'])for(const op of ['INSERT','UPDATE','DELETE'])assert.equal(await rpc('app_trip_content_writable',[id(740),kind,op]),false,`${kind}/${op}`);
  await assert.rejects(rpc('app_settle_transfer',[id(774),id(740),id(702),100,'KRW']),e=>e.code==='42501');
  await assert.rejects(rpc('app_confirm_day',[id(740),1,'2020-01-01']),e=>e.code==='42501');
  await assert.rejects(rows("insert into trip_itinerary(trip_id,day,location) values($1,1,'禁止')",[id(740)]),e=>e.code==='42501');
  await rpc('app_local_reserve_photo',[id(740),1,path]);
  await rows("insert into trip_photos(trip_id,day,url,is_storage,storage_path) values($1,1,'',true,$2)",[id(740),path]);
  await assert.rejects(rows("insert into trip_photos(trip_id,day,url,is_storage,storage_path) values($1,1,'',true,$2)",[id(740),path.replace(id(780),id(781))]),e=>e.code==='42501');
 });
 await as(602,()=>assert.rejects(rows("insert into trip_photos(trip_id,day,url,is_storage,storage_path) values($1,1,'',true,$2)",[id(740),path]),e=>e.code==='42501'));
 assert.equal((await rows('select * from trip_photos')).length,1);
});
test('archived read-only matrix; reopen reason/audit survives automatic refresh; revoked qualification still fails',async()=>{
 await transition('archive','合成封存原因',await version());
 await as(601,async()=>{
  for(const kind of ['trips','trip_expenses','trip_itinerary','trip_bucket_list','trip_memos','trip_journals','trip_photos','actual_visits','activity_participation','wallet_items','lodging_stays','flight_segments','trip_plans'])for(const op of ['INSERT','UPDATE','DELETE'])assert.equal(await rpc('app_trip_content_writable',[id(740),kind,op]),false,`${kind}/${op}`);
  await assert.rejects(rpc('app_local_reserve_photo',[id(740),1,`trips/${id(740)}/day1/${id(701)}_${id(782)}.png`]),e=>e.code==='42501');
 });
 await transition('reopen','合成補登原因',await version());const v=await version();await transition('refresh','',v);assert.equal(await version(),v);
 assert.equal((await rows('select manual_lifecycle from trips'))[0].manual_lifecycle,'wrap_up');assert.equal((await rows("select reason from trip_lifecycle_events where to_state='wrap_up' order by version desc"))[0].reason,'合成補登原因');
 await db.exec('delete from trip_participants where member_id=$1'.replace('$1',`'${id(702)}'`));
 await as(602,async()=>{assert.deepEqual(await rows('select * from actual_visits'),[]);await assert.rejects(rpc('app_confirm_day',[id(740),1,'2020-01-01']),e=>e.code==='42501');});
 await as(601,()=>assert.rejects(rpc('app_confirm_day',[id(740),1,'2020-01-01']),e=>e.code==='42501'),'anon');
});
test('fail-closed rollback retains personal records and audit, revokes RPCs and all writes',async()=>{
 const visits=await rows('select * from actual_visits order by id'),events=await rows('select * from trip_lifecycle_events order by id');
 await db.exec(await readFile('supabase/phase2/20261226000600_records_archive.rollback.sql','utf8'));
 assert.deepEqual(await rows('select * from actual_visits order by id'),visits);assert.deepEqual(await rows('select * from trip_lifecycle_events order by id'),events);
 await as(601,()=>assert.rejects(rpc('app_confirm_day',[id(740),1,'2020-01-01']),e=>e.code==='42501'));
});
