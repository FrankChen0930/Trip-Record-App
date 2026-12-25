import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stagingDatabase} from './staging-bootstrap.mjs';
import {loadLayer,fileSql} from '../../scripts/staging/common.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const trip=id(80);let db,stay;
const q=async(s,a=[])=>(await db.query(s,a)).rows;
async function as(n,fn,role='authenticated'){
 await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(n?{sub:id(n)}:{})]);await db.exec(`set role ${role}`);
 try{return await fn();}finally{await db.exec('reset role');}
}
const input={trip_id:trip,name:'B11 合成住宿',check_in_local:'2027-01-16T15:00',check_out_local:'2027-01-18T11:00',tz:'Asia/Seoul',total_price_minor:301,currency:'KRW'};
const members=[id(11),id(12),id(13)];
const rooms=[{name:'雙人房',room_type:'雙床',price_minor:101,member_ids:[id(11),id(12)]},{name:'單人房',room_type:'單床',price_minor:200,member_ids:[id(13)]}];
const save=async(value=input,r=stay,allocation=rooms,guests=members)=>(await q('select app_save_lodging($1,$2,$3,$4,$5) r',[r?.id??null,r?.version??null,JSON.stringify(value),guests,JSON.stringify(allocation)]))[0].r;
const read=async(t=trip)=>q('select * from lodging_stays where trip_id=$1',[t]);
before(async()=>{
 db=await stagingDatabase();for(const f of (await loadLayer('upgrade')).files)await db.exec(await fileSql(f));
 for(let n=1;n<=6;n++){
 await q('insert into auth.users(id,email) values($1,$2)',[id(n),`b11-${n}@example.test`]);
 await q("insert into trip_members(id,nickname,user_id,status) values($1,$2,$3,'active')",[id(n+10),`合成旅伴${n}`,id(n)]);
 }
 await db.exec(`insert into groups(id,name) values('${id(70)}','合成圈'),('${id(71)}','另一圈');insert into group_members(group_id,member_id) values('${id(70)}','${id(11)}'),('${id(71)}','${id(14)}');`);
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'B11',$2,'2027-01-16','2027-01-20')",[trip,id(70)]));
 await db.exec(`insert into trip_participants(trip_id,member_id,kind) values('${trip}','${id(12)}','cross_group'),('${trip}','${id(13)}','one_off'),('${trip}','${id(16)}','one_off');`);
});
after(async()=>{await db?.close();});
test('B11 two multi-night bookings persist exact allocations; checkout excluded by local dates; CAS atomic',async()=>{
 await as(1,async()=>{
 stay=await save();assert.deepEqual(stay.rooms,rooms);
 const second=await save({...input,name:'換宿',check_in_local:'2027-01-18T15:00',check_out_local:'2027-01-20T11:00'},null,[]);
 assert.deepEqual(second.rooms,[]);
 assert.equal((await q('select sum(check_out_local::date-check_in_local::date)::int n from lodging_stays where trip_id=$1',[trip]))[0].n,4);
 const old=stay;stay=await save({...input,name:'已更新'});
 await assert.rejects(save(input,old),/VERSION_CONFLICT/);assert.equal((await read()).find(r=>r.id===stay.id).name,'已更新');
 });
 await as(3,async()=>{assert.equal((await read()).length,2);stay=await save();});
});
test('B11 malformed rooms, mismatch, duplicate/foreign guests and old-client invalidation all roll back',async()=>{
 await as(1,async()=>{
 const bad=[null,{},[{}],[{...rooms[0],price_minor:-1}],[{...rooms[0],price_minor:1.5}],[{...rooms[0],price_minor:'101'}],[{...rooms[0],name:''}],[{...rooms[0],member_ids:[]}],[{...rooms[0],member_ids:[id(15)]}],rooms.map(r=>({...r,private_code:'no'})),[...rooms,rooms[0]],[{...rooms[0],member_ids:members}],rooms.map(r=>({...r,price_minor:r.price_minor+1}))];
 for(const allocation of bad){const before=await read();await assert.rejects(save(input,stay,allocation));assert.deepEqual(await read(),before);}
 for(const guests of [[id(11),id(11)],null,[id(15)]])await assert.rejects(save(input,stay,[],guests));
 await assert.rejects(save({...input,currency:null}));
 await assert.rejects(save({...input,total_price_minor:null}));
 await assert.rejects(save({...input,version:999}));
 await assert.rejects(q('update lodging_stays set rooms=$1 where id=$2',[JSON.stringify([]),stay.id]),/permission denied/);
 const before=await read();
 await assert.rejects(q("select app_save_travel_booking('stay',$1,$2,$3,$4)",[stay.id,stay.version,JSON.stringify(input),[id(11)]]),/ALLOCATION_INVALID/);
 assert.deepEqual(await read(),before);
 await assert.rejects(q('update lodging_stays set total_price_minor=0 where id=$1',[stay.id]),/ALLOCATION_INVALID/);
 });
});
test('B11 an unbound companion can take a bed and a share; a stay may still have no guests chosen',async()=>{
 await q("insert into trip_members(id,nickname,status) values($1,'合成未綁定','unbound')",[id(17)]);await q("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'one_off')",[trip,id(17)]);
 await as(1,async()=>{
 const extra=await save({...input,name:'含未綁定'},null,[{name:'家庭房',room_type:'',price_minor:301,member_ids:[id(11),id(17)]}],[id(11),id(17)]);assert.equal(extra.rooms[0].member_ids.length,2);
 const empty=await save({...input,name:'尚未選人'},null,[],[]);assert.deepEqual(empty.rooms,[]);
 });
 await q("delete from lodging_stays where name in ('含未綁定','尚未選人')");
});
test('B11 outsider, other circle, anon, revoked and suspended denied; one-off limited to own trip',async()=>{
 for(const n of [4,5])await as(n,async()=>{assert.deepEqual(await read(),[]);await assert.rejects(save(),/FORBIDDEN/);});
 await as(null,async()=>{await assert.rejects(save(),/permission denied/);await assert.rejects(read(),/permission denied/);},'anon');
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'另一趟',$2,'2027-01-16','2027-01-20')",[id(81),id(70)]));
 await as(3,async()=>{assert.deepEqual(await read(id(81)),[]);await assert.rejects(save({...input,trip_id:id(81)}),/FORBIDDEN/);});
 await db.exec(`delete from trip_participants where trip_id='${trip}' and member_id='${id(12)}';update trip_members set status='suspended' where id='${id(16)}';`);
 for(const n of [2,6])await as(n,async()=>{assert.deepEqual(await read(),[]);await assert.rejects(save(),/FORBIDDEN/);});
});
test('B11 archived immutable; explicit EXECUTE, replay and rollback retain rows and allocations',async()=>{
 await as(1,async()=>{
 const version=async()=>(await q('select version from trips where id=$1',[trip]))[0].version;
 await q("select app_transition_trip($1,'complete',$2,'合成完成')",[trip,await version()]);
 await q("select app_transition_trip($1,'archive',$2,'合成封存')",[trip,await version()]);
 assert.equal((await read()).length,2);await assert.rejects(save(),/FORBIDDEN/);
 });
 const migration=await readFile('supabase/phase4/20261226000500_lodging_allocation.sql','utf8');await db.exec(migration);await db.exec(migration);
 assert.equal((await q("select has_function_privilege('anon','app_save_lodging(uuid,integer,jsonb,uuid[],jsonb)','EXECUTE') ok"))[0].ok,false);
 assert.equal((await q("select has_function_privilege('authenticated','app_lodging.valid(jsonb,uuid[],bigint,text)','EXECUTE') ok"))[0].ok,false);
 await db.exec(await readFile('supabase/phase4/20261226000500_lodging_allocation.rollback.sql','utf8'));
 await as(1,()=>assert.rejects(save(),/permission denied/));
 assert.deepEqual((await q('select rooms from lodging_stays where id=$1',[stay.id]))[0].rooms,rooms);
 await db.exec(migration);await as(3,async()=>assert.deepEqual((await read()).find(r=>r.id===stay.id).rooms,rooms));
});
