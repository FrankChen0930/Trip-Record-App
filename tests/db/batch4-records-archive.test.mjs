import {before,after,test} from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {computeBalances,getTransactions} from '../../features/expenses/settle.ts';
import {stagingDatabase} from './staging-bootstrap.mjs';import {loadLayer,fileSql} from '../../scripts/staging/common.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db,invitation,reviewApplication;const quickInvites=[];const rows=async(q,a=[]) => (await db.query(q,a)).rows;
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
 await db.query("insert into auth.identities(user_id,provider,identity_data) values($1,'google',$2)",[id(603),{email:'records-603@example.test',email_verified:true}]);
 await db.query('insert into auth.users(id,email) values($1,$2)',[id(604),'records-604@example.test']);
 await db.query("insert into trip_members(id,nickname,user_id,status) values($1,'合成新旅伴',$2,'active')",[id(704),id(604)]);
 await db.query("insert into auth.identities(user_id,provider,identity_data) values($1,'google',$2)",[id(604),{email:'records-604@example.test',email_verified:true}]);
 await db.query("update group_members set role='admin' where group_id=$1 and member_id=$2",[id(710),id(701)]);
 for(const type of ['trip','group_trip'])quickInvites.push(await as(601,()=>rpc('app_create_invitation',[{type,groupId:id(710),tripId:id(740)},'quick'])));

 invitation=await as(601,()=>rpc('app_create_invitation',[{type:'trip',groupId:id(710),tripId:id(740)},'email_bound',null,null,null,'records-603@example.test',null,id(703)]));
 const review=await as(601,()=>rpc('app_create_invitation',[{type:'trip',groupId:id(710),tripId:id(740)},'review',null,null,null,null,null,id(703)]));
 reviewApplication=(await as(603,()=>rpc('app_accept_invitation',[review.token]))).applicationId;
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
test('R15 omitted coordinates survive date/rating correction, footprint query and daily retry; explicit clear is distinct',async()=>{
 await as(601,async()=>{
  const visit=(await rows('select * from actual_visits where lat=37 limit 1'))[0];
  assert.ok(visit);
  await rows('select app_save_visit(p_trip=>$1,p_key=>$2,p_date=>$3,p_location=>$4,p_rating=>4)',[id(740),visit.id,'2020-01-03',visit.location]);
  await rpc('app_confirm_day',[id(740),1,'2020-01-01']);
  const found=await rows('select * from actual_visits where id=$1',[visit.id]);
  assert.equal(found.length,1);assert.equal(found[0].lat,37);assert.equal(found[0].lng,127);assert.equal(found[0].private_rating,4);
  assert.equal((await rows('select id from actual_visits where id=$1 and lat is not null and lng is not null',[visit.id])).length,1);
  assert.equal((await rows('select * from actual_visits where source_key=$1',[visit.source_key])).length,1);
  await rows('select app_save_visit(p_trip=>$1,p_key=>$2,p_date=>$3,p_location=>$4,p_clear_coordinates=>true)',[id(740),visit.id,'2020-01-03',visit.location]);
  assert.deepEqual((await rows('select lat,lng from actual_visits where id=$1',[visit.id]))[0],{lat:null,lng:null});
 });
});
test('R15 local reservation rechecks operations after the lock and leaves no reservation',async()=>{
 const original=(await rows("select pg_get_functiondef('app_phase1.require_operations()'::regprocedure) body"))[0].body;
 // Deterministic interleaving: first check succeeds, then operations close before the lock returns.
 await db.exec(`alter function app_phase1.require_operations() rename to r15_original_operations;
 create sequence app_local.r15_checks;
 create function app_phase1.require_operations() returns void language plpgsql security definer set search_path='' as $$begin
 perform app_phase1.r15_original_operations();
 if nextval('app_local.r15_checks')=1 then update app_phase1.state set active=false;end if;
 end$$;`);
 const path=`trips/${id(740)}/day1/${id(701)}_${id(785)}.png`;
 try {
  await as(601,()=>assert.rejects(rpc('app_local_reserve_photo',[id(740),1,path]),e=>e.code==='42501'));
  assert.deepEqual(await rows('select * from app_local.photo_uploads where path=$1',[path]),[]);
  const body=(await rows("select pg_get_functiondef('app_local_reserve_photo(uuid,integer,text)'::regprocedure) body"))[0].body;
  assert.match(body,/for share;\s*perform app_phase1.require_operations\(\);/);
 }finally{await db.exec('drop function app_phase1.require_operations();alter function app_phase1.r15_original_operations() rename to require_operations;drop sequence app_local.r15_checks;update app_phase1.state set active=true');await db.exec(original);}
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
test('R15 membership=1 multi-currency=0: actual RPC UUID transfer, re-read zero balances and retry once',async()=>{
 const members=await rows('select * from trip_members where id in ($1,$2) order by id',[id(701),id(702)]);
 await db.query("insert into trip_expenses(id,trip_id,item_name,amount,payer,participants) values($1,$2,'合成舊台幣帳',200,'合成旅伴602',array['合成旅伴601','合成旅伴602'])",[id(786),id(740)]);
 const ledger=()=>rows('select * from trip_expenses where id=$1 or settlement_key=$2 order by id',[id(786),id(787)]);
 try {
  const [transfer]=getTransactions(computeBalances(members,await ledger(),true));
  assert.deepEqual(transfer,{from:id(701),to:id(702),amt:100});
  const args=[id(787),id(740),transfer.to,transfer.amt*100,'TWD'];
  const first=await as(601,()=>rpc('app_settle_transfer',args));
  assert.equal(await as(601,()=>rpc('app_settle_transfer',args)),first);
  assert.equal((await ledger()).length,2);
  assert.deepEqual(computeBalances(members,await ledger(),true),{[id(701)]:0,[id(702)]:0});
 }finally{await db.query('delete from trip_expenses where id=$1 or settlement_key=$2',[id(786),id(787)]);}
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
 await db.exec(`update trip_itinerary set phase1_shared=true where id='${id(751)}';
 insert into trip_memos(trip_id,member_id,content) values('${id(740)}','${id(701)}','合成私註');
 insert into trip_journals(trip_id,day,content) values('${id(740)}',1,'合成日記');
 insert into trip_bucket_list(trip_id,category,title) values('${id(740)}','attraction','合成候選');
 insert into wallet_items(trip_id,category,title,created_by) values('${id(740)}','other','合成票夾','${id(701)}');
 insert into lodging_stays(trip_id,name,check_in_local,check_out_local,tz) values('${id(740)}','合成住宿','2020-01-01','2020-01-03','Asia/Seoul');
 insert into flight_segments(trip_id,dep_local,dep_tz,arr_local,arr_tz) values('${id(740)}','2020-01-01 08:00','Asia/Taipei','2020-01-01 12:00','Asia/Seoul');`);
 await transition('archive','合成封存原因',await version());
 await as(601,async()=>{
  for(const kind of ['trips','trip_expenses','trip_itinerary','trip_bucket_list','trip_memos','trip_journals','trip_photos','actual_visits','activity_participation','wallet_items','lodging_stays','flight_segments','trip_plans'])for(const op of ['INSERT','UPDATE','DELETE'])assert.equal(await rpc('app_trip_content_writable',[id(740),kind,op]),false,`${kind}/${op}`);
  await assert.rejects(rpc('app_local_reserve_photo',[id(740),1,`trips/${id(740)}/day1/${id(701)}_${id(782)}.png`]),e=>e.code==='42501');
  const before=await rows('select * from actual_visits order by id');
  for(const [name,args] of [
   ['app_confirm_day',[id(740),1,'2020-01-01']],
   ['app_set_activity_participation',[id(740),id(751),false,'合成組']],
   ['app_save_visit',[id(740),id(799),'2020-01-01','封存拒絕',null,null,null]],
   ['app_settle_transfer',[id(798),id(740),id(702),100,'TWD']],
   ['app_pretrip_write',[id(740),'create_plan',JSON.stringify({name:'封存拒絕'}),await version()]],
  ]) await assert.rejects(rpc(name,args),e=>e.code==='42501',name);
  for(const table of ['trips','trip_itinerary','trip_expenses','trip_photos','actual_visits','activity_participation','trip_plans','trip_bucket_list','trip_memos','trip_journals','wallet_items','lodging_stays','flight_segments']) {
   await db.exec('reset role');
   const saved=await rows(`select * from ${table} order by id`.replace('activity_participation order by id','activity_participation order by itinerary_id,member_id'));
   await db.exec('set role authenticated');
   assert.ok(saved.length,table+' requires existing rows');
   const key=table==='activity_participation'?'itinerary_id':'id';
   await assert.rejects(rows(`insert into ${table} select (jsonb_populate_record(null::${table},$1::jsonb)).*`,[JSON.stringify({...saved[0],...(table==='activity_participation'?{member_id:id(703)}:{id:id(997)})})]),e=>e.code==='42501',`${table}/INSERT`);
   try{assert.deepEqual(await rows(`delete from ${table} where ${key}=$1 returning *`,[saved[0][key]]),[]);}catch(e){assert.equal(e.code,'42501');}
   const col=table==='trips'?'name':table==='activity_participation'?'subgroup':table==='trip_expenses'?'item_name':table==='trip_photos'?'url':table==='trip_plans'?'name':table==='trip_bucket_list'||table==='wallet_items'?'title':table==='lodging_stays'?'name':table==='flight_segments'?'flight_no':table==='trip_memos'||table==='trip_journals'?'content':'location';
   try{assert.deepEqual(await rows(`update ${table} set ${col}=$1 where ${key}=$2 returning *`,['封存拒絕',saved[0][key]]),[]);}catch(e){assert.equal(e.code,'42501');}
   await db.exec('reset role');
   assert.deepEqual(await rows(`select * from ${table} order by ${table==='activity_participation'?'itinerary_id,member_id':'id'}`),saved);
   await db.exec('set role authenticated');
  }
  assert.deepEqual(await rows('select * from actual_visits order by id'),before);

 });
 await as(601,async()=>{
  await assert.rejects(rpc('app_add_trip_participant',[id(740),id(703)]),e=>e.code==='42501');
  await assert.rejects(rpc('app_approve_application',[reviewApplication]),e=>e.code==='42501');
  await rpc('app_remove_trip_participant',[id(740),id(702)]);
  await rpc('app_publish_trip_item',[id(740),'itinerary',id(751),false]);
  assert.equal((await rows('select phase1_shared from trip_itinerary where id=$1',[id(751)]))[0].phase1_shared,false);
 });
 await as(603,()=>assert.rejects(rpc('app_accept_invitation',[invitation.token]),e=>e.code==='42501'));
 for(const invite of quickInvites){
  await as(604,()=>assert.rejects(rpc('app_accept_invitation',[invite.token]),e=>e.code==='42501'));
  assert.equal((await rows('select used_count from invitations where id=$1',[invite.id]))[0].used_count,0);
  assert.deepEqual(await rows('select * from invitation_receipts where invitation_id=$1',[invite.id]),[]);
 }
 assert.deepEqual(await rows('select * from group_members where member_id=$1',[id(704)]),[]);

 assert.equal((await rows('select used_count from invitations where id=$1',[invitation.id]))[0].used_count,0);
 assert.equal((await rows('select status from invite_applications where id=$1',[reviewApplication]))[0].status,'pending');
 assert.deepEqual(await rows('select * from trip_participants where trip_id=$1 and member_id=$2',[id(740),id(703)]),[]);
 await transition('reopen','合成補登原因',await version());
 await as(601,()=>rpc('app_add_trip_participant',[id(740),id(702)]));
 await as(603,()=>rpc('app_accept_invitation',[invitation.token]));
 await as(604,()=>rpc('app_accept_invitation',[quickInvites[1].token]));
 assert.equal((await rows('select * from trip_participants where trip_id=$1 and member_id=$2',[id(740),id(703)])).length,1);
const v=await version();await transition('refresh','',v);assert.equal(await version(),v);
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
