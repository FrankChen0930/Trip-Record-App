import { applyReviewed, proveReviewed } from './reviewed-sql.mjs';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stagingDatabase} from './staging-bootstrap.mjs';
import {loadLayer,fileSql} from '../../scripts/staging/common.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db;const trip=id(80);let candidate,item,memo,expense,wallet,snapshot;
const q=async(sql,args=[]) => (await db.query(sql,args)).rows;
async function as(n,action,role='authenticated') {
 await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(n?{sub:id(n)}:{})]);await db.exec(`set role ${role}`);
 try{return await action();}finally{await db.exec('reset role');}
}
const version=async()=>Number((await q('select version from trips where id=$1',[trip]))[0]?.version??1);
const write=async(kind,key,action='delete',v)=> (await q('select app_recycle_write($1,$2,$3,$4) r',[kind,key,action,v??await version()]))[0].r;
const pre=async(action,data={})=>(await q('select app_pretrip_write($1,$2,$3,$4) r',[trip,action,JSON.stringify(data),await version()]))[0].r;
before(async()=>{
 db=await stagingDatabase();for(const f of (await loadLayer('upgrade')).files)await db.exec(await fileSql(f));
 await applyReviewed(db);
 for(let n=1;n<=5;n++){
 await q('insert into auth.users(id,email) values($1,$2)',[id(n),`c08-${n}@example.test`]);
 await q("insert into trip_members(id,nickname,user_id,status) values($1,$2,$3,'active')",[id(n+10),`合成旅伴${n}`,id(n)]);
 }
 await db.exec(`insert into groups(id,name) values('${id(70)}','合成群組'),('${id(71)}','另一群組');insert into group_members(group_id,member_id) values('${id(70)}','${id(11)}'),('${id(71)}','${id(14)}');`);
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'C08',$2,'2027-01-16','2027-01-20')",[trip,id(70)]));
 await db.exec(`insert into trip_participants(trip_id,member_id,kind) values('${trip}','${id(12)}','cross_group'),('${trip}','${id(13)}','one_off');`);
 await as(1,async()=>{
 await pre('create_plan',{name:'A'});candidate=(await pre('candidate',{title:'復原咖啡',category:'cafe'})).id;
 item=(await pre('place',{candidateId:candidate,day:1})).id;
 memo=(await q("insert into trip_memos(trip_id,title,content,type) values($1,'復原筆記','內容','text') returning id",[trip]))[0].id;
 expense=(await q("insert into trip_expenses(trip_id,item_name,amount,payer,participants) values($1,'未付款支出',100,$2,$3) returning id",[trip,id(11),[id(11)]]))[0].id;
 wallet=(await q("select app_save_travel_booking('wallet',null,null,$1,$2) r",[JSON.stringify({trip_id:trip,category:'ticket',title:'復原票券'}),[id(11)]]))[0].r.id;
 });
});
after(async()=>{await db?.close();});
test('C08 all five kinds use RPC, retain physical rows, hide every ordinary/formal/draft/shared read and totals',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{
 await assert.rejects(write('candidate',candidate),/REFERENCED/);
 await write('itinerary',item);await write('candidate',candidate);await write('memo',memo);await write('expense',expense);await write('wallet',wallet);
 for(const tab of ['trip_itinerary','trip_bucket_list','trip_memos','trip_expenses','wallet_items'])assert.equal((await q(`select * from ${tab} where trip_id=$1`,[trip])).length,0,tab);
 assert.equal((await q('select * from app_formal_itinerary($1)',[trip])).length,0);
 assert.equal((await q('select * from app_formal_itineraries($1)',[[trip]])).length,0);
 assert.equal((await q('select * from app_pretrip_items($1)',[trip])).length,0);
 assert.equal((await q('select coalesce(sum(amount),0) total from trip_expenses where trip_id=$1',[trip]))[0].total,'0');
 assert.equal((await q('select app_trip_shared_content($1) r',[trip]))[0].r.itinerary.length,0);
 await db.exec('reset role');await db.exec('update app_import.state set enabled=true');await db.exec('set role authenticated');
 assert.equal((await q('select app_import_read($1) r',[trip]))[0].r.places.length,0);
 assert.equal((await q('select travel_wallet_read($1) r',[wallet]))[0].r,false);
 await assert.rejects(q("select app_travel_booking_members('wallet',$1)",[wallet]),/TRAVEL_FORBIDDEN/);
 assert.equal((await q('select app_confirm_day($1,1,$2) n',[trip,'2027-01-16']))[0].n,0);
 assert.equal((await q('select * from travel_preparation_status where trip_id=$1',[trip])).length,0);
 const rows=(await q('select app_recycle_list($1) r',[trip]))[0].r;assert.equal(rows.length,5);
 assert.equal(Date.parse(rows[0].expires_at)-Date.parse(rows[0].deleted_at),30*86400000);
 await assert.rejects(q('delete from trip_memos where id=$1',[memo]),/permission denied/);
 await assert.rejects(pre('place',{candidateId:candidate,day:1}),/NOT_FOUND/);
 });
 for(const tab of ['trip_itinerary','trip_bucket_list','trip_memos','trip_expenses','wallet_items'])assert.equal((await q(`select * from ${tab} where trip_id=$1 and deleted_at is not null`,[trip])).length,1);
});
test('C08 outsiders, other circle, anonymous, revoked member, private owner and stale version denied',async()=>{
 await proveReviewed(db);
 for(const n of [4,5])await as(n,async()=>{await assert.rejects(write('memo',memo,'restore'),/FORBIDDEN/);await assert.rejects(q('select app_recycle_list($1)',[trip]),/FORBIDDEN/);});
 await as(null,()=>assert.rejects(write('memo',memo,'restore'),/permission denied/),'anon');
 await as(2,()=>assert.rejects(write('expense',expense,'restore'),/FORBIDDEN/));
 await as(3,()=>assert.rejects(write('expense',expense,'restore'),/FORBIDDEN/));
 await as(3,()=>assert.rejects(write('wallet',wallet,'restore'),/FORBIDDEN/));
 await as(1,()=>assert.rejects(write('memo',memo,'restore',0),/CONFLICT/));
 await db.exec(`delete from trip_participants where trip_id='${trip}' and member_id='${id(12)}';`);
 await as(2,()=>assert.rejects(write('memo',memo,'restore'),/FORBIDDEN/));
});
test('C08 one-off current companion can restore shared rows; parents first, ownership rechecked, persistence and expiry enforced',async()=>{
 await proveReviewed(db);
 await as(3,async()=>{
 await assert.rejects(write('itinerary',item,'restore'),/PARENT_DELETED/);
 await write('candidate',candidate,'restore');await write('itinerary',item,'restore');await write('memo',memo,'restore');
 });
 await as(1,async()=>{await write('expense',expense,'restore');await write('wallet',wallet,'restore');});
 await as(1,async()=>{
 assert.equal((await q('select * from app_formal_itinerary($1)',[trip])).length,1);
 assert.equal((await q('select app_recycle_list($1) r',[trip]))[0].r.length,0);
 await write('memo',memo);
 });
 // Synthetic clock aging under the private transaction capability; client cannot set it.
 await db.exec(`begin;insert into app_recycle.capabilities values(txid_current(),'trip_memos','${memo}');update trip_memos set deleted_at=now()-interval '31 days' where id='${memo}';delete from app_recycle.capabilities;commit;`);
 await as(1,async()=>{assert.equal((await q('select app_recycle_list($1) r',[trip]))[0].r.length,0);await assert.rejects(write('memo',memo,'restore'),/EXPIRED/);});
});
test('C08 reference/payment/footprint checks protect rows and new links cannot target tombstones',async()=>{
 await proveReviewed(db);
 // Retained payment evidence cannot be hidden by an otherwise valid author.
 await q("insert into booking_payment_events(id,trip_id,ref_type,ref_id,created_by,phase,amount_minor,currency,total_minor,payer_member_id,participant_ids) values($1,$2,'wallet_item',$3,$4,'deposit',100,'TWD',100,$4,$5)",[id(91),trip,wallet,id(11),[id(11)]]);
 await q('update trip_expenses set payment_event_id=$1 where id=$2',[id(91),expense]);
 await as(1,async()=>{
 await assert.rejects(write('expense',expense),/PAYMENT/);
 await q("select app_set_activity_participation($1,$2,false,'全員')",[trip,item]);
 await q('select app_confirm_day($1,1,$2)',[trip,'2027-01-16']);
 const visits=()=>q('select * from actual_visits where itinerary_id=$1',[item]),kept=await visits();assert.equal(kept.length,1);
 await write('itinerary',item);assert.deepEqual(await visits(),kept);
 await q("select app_save_visit($1,$2,'2027-01-17',$3)",[trip,kept[0].id,'修正後足跡']);
 await write('itinerary',item,'restore');assert.equal((await visits()).length,1);
 await q("update wallet_items set payment_status='paid' where id=$1",[wallet]);await assert.rejects(write('wallet',wallet),/PAYMENT/);
 const transfer=(await q('select app_settle_transfer($1,$2,$3,100,$4) id',[id(90),trip,id(13),'TWD']))[0].id;
 await assert.rejects(write('expense',transfer),/PAYMENT/);await assert.rejects(write('expense',expense),/PAYMENT/);
 const spare=(await pre('candidate',{title:'已刪候選',category:'cafe'})).id;await write('candidate',spare);
 await assert.rejects(pre('vote',{candidateId:spare,preference:3}),/NOT_FOUND/);
 await assert.rejects(q('update wallet_items set deleted_at=now() where id=$1',[wallet]),/RPC_REQUIRED|permission denied/);
 });
});
test('C08 formal snapshot restore is organizer-only, transactional CAS, creates lineage without changing paid/visit/shared records',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{const b=await pre('create_plan',{name:'B'});await pre('apply',{planId:b.id});snapshot=(await q('select id from trip_plan_snapshots where trip_id=$1 order by created_at limit 1',[trip]))[0].id;});
 const preserved={};for(const tab of ['trip_expenses','wallet_items','actual_visits'])preserved[tab]=await q(`select * from ${tab} where trip_id=$1 order by id`,[trip]);
 // Mid-transaction failure must roll back the saved displaced version and new plan.
 const bad=(await q("insert into trip_plan_snapshots(trip_id,plan_id,version,items) select trip_id,plan_id,version,jsonb_set(items,'{0,day}','999'::jsonb) from trip_plan_snapshots where id=$1 returning id",[snapshot]))[0].id;
 const before=await q('select active_plan_id,version from trips where id=$1',[trip]);
 const plans=await q('select id from trip_plans where trip_id=$1 order by id',[trip]);
 const snaps=await q('select id from trip_plan_snapshots where trip_id=$1 order by id',[trip]);
 await as(1,()=>assert.rejects(q('select app_restore_plan_snapshot($1,$2,$3)',[trip,bad,before[0].version]),/DAY_OUT_OF_RANGE/));
 assert.deepEqual(await q('select active_plan_id,version from trips where id=$1',[trip]),before);
 assert.deepEqual(await q('select id from trip_plans where trip_id=$1 order by id',[trip]),plans);
 assert.deepEqual(await q('select id from trip_plan_snapshots where trip_id=$1 order by id',[trip]),snaps);
 // A snapshot belonging to another accessible trip must never be transplanted.
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'另一趟',$2,'2027-01-16','2027-01-20')",[id(81),id(70)]));
 await q("insert into trip_plans(id,trip_id,name) values($1,$2,'外部方案')",[id(82),id(81)]);
 await q("insert into trip_plan_snapshots(id,trip_id,plan_id,version,items) values($1,$2,$3,1,'[]')",[id(83),id(81),id(82)]);
 await as(1,()=>assert.rejects(q('select app_restore_plan_snapshot($1,$2,$3)',[trip,id(83),before[0].version]),/NOT_FOUND/));
 const restore=async(v)=>q('select app_restore_plan_snapshot($1,$2,$3) r',[trip,snapshot,v??await version()]);
 await as(3,()=>assert.rejects(restore(),/ORGANIZER/));await as(4,()=>assert.rejects(restore(),/ORGANIZER/));
 await as(1,async()=>{
 await assert.rejects(restore(0),/CONFLICT/);
 const old=await version();const r=(await restore(old))[0].r;assert.ok(r.version>old);
 assert.equal((await q('select * from app_formal_itinerary($1)',[trip])).length,1);
 assert.equal((await q('select restored_from from trip_plan_snapshots where id=$1',[r.id]))[0].restored_from,snapshot);
 await assert.rejects(restore(old),/CONFLICT/);
 });
 for(const tab of Object.keys(preserved))assert.deepEqual(await q(`select * from ${tab} where trip_id=$1 order by id`,[trip]),preserved[tab]);
 // A cross-trip snapshot is rejected before any writes.
 await as(1,()=>assert.rejects(q('select app_restore_plan_snapshot($1,$2,$3)',[trip,id(999),1]),/CONFLICT|NOT_FOUND/));
});
test('C08 archived trip forbids restore; additive replay and rollback retain hidden data and revoke RPC access',async()=>{
 await proveReviewed(db);
 await as(1,async()=>{await q("select app_transition_trip($1,'complete',$2,'合成完成')",[trip,await version()]);await q("select app_transition_trip($1,'archive',$2,'合成封存')",[trip,await version()]);await assert.rejects(write('memo',memo,'restore'),/FORBIDDEN/);});
 const migration=await readFile('supabase/phase4/20261226000100_recycle_bin.sql','utf8');await db.exec(migration);await db.exec(migration);
 await db.exec(await readFile('supabase/phase4/20261226000100_recycle_bin.rollback.sql','utf8'));
 assert.equal((await q('select enabled from app_recycle.state'))[0].enabled,false);
 await as(1,()=>assert.rejects(q('select app_recycle_list($1)',[trip]),/permission denied/));
 assert.equal((await q('select count(*) n from trip_memos where id=$1 and deleted_at is not null',[memo]))[0].n,1);
});
