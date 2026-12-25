import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stagingDatabase } from './staging-bootstrap.mjs';
import { loadLayer, fileSql } from '../../scripts/staging/common.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const trip=id(80); let db;
const q=async(s,a=[]) => (await db.query(s,a)).rows;
async function as(n,fn,role='authenticated') {await db.exec(`set role ${role}`);await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:n?id(n):null})]);try{return await fn();}finally{await db.exec('reset role');}}
const add=(member,content)=>q("insert into trip_memos(trip_id,member_id,content,type) values($1,$2,$3,'text') returning id",[trip,member,content]);
const read=async()=>(await q('select content from trip_memos where trip_id=$1 order by content',[trip])).map(r=>r.content);
// 1 organizer, 2 participant, 3 one-off companion, 4 circle member not on the trip, 5 other circle.
before(async()=>{
 db=await stagingDatabase();for(const f of (await loadLayer('upgrade')).files) await db.exec(await fileSql(f));
 for(let n=1;n<=5;n++) {await q('insert into auth.users(id,email) values($1,$2)',[id(n),`memo-${n}@example.test`]);await q("insert into trip_members(id,nickname,user_id,status) values($1,$2,$3,'active')",[id(n+10),'合成旅伴',id(n)]);}
 await db.exec(`insert into groups(id,name) values('${id(70)}','合成群組'),('${id(71)}','其他群組');insert into group_members(group_id,member_id) values('${id(70)}','${id(11)}'),('${id(70)}','${id(12)}'),('${id(70)}','${id(14)}'),('${id(71)}','${id(15)}');`);
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成筆記旅程',$2,'2027-01-16','2027-01-20')",[trip,id(70)]));
 await q("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'group_member'),($1,$3,'one_off')",[trip,id(12),id(13)]);
});
after(async()=>db?.close());
test('organizer and participants co-edit shared notes; personal notes stay private',async()=>{
 for(const n of [1,2,3]) {await as(n,()=>add(null,`共用${n}`));await as(n,()=>add(id(n+10),`個人${n}`));}
 for(const n of [1,2,3]) assert.deepEqual(await as(n,read),['個人'+n,'共用1','共用2','共用3'].sort());
 assert.equal((await as(2,()=>q("update trip_memos set content='共用1改' where content='共用1' returning id"))).length,1);
 assert.equal((await as(2,()=>q("update trip_memos set content='x' where content='個人1' returning id"))).length,0);
 await assert.rejects(as(2,()=>q("delete from trip_memos where content='個人1' returning id")),/permission denied/);
 await as(3,async()=>{const memo=(await q("select id from trip_memos where content='共用3'"))[0];const v=(await q('select version from trips where id=$1',[trip]))[0].version;assert.equal((await q("select app_recycle_write('memo',$1,'delete',$2) r",[memo.id,v]))[0].r.id,memo.id);});
});
test('no one writes into another person list, or moves a note there',async()=>{
 await assert.rejects(as(1,()=>add(id(12),'冒名')),/row-level security/);
 await assert.rejects(as(1,()=>q('update trip_memos set member_id=$1 where content=$2',[id(12),'共用1改'])),/row-level security/);
});
test('outsiders, anon, removed companions and archived trips are refused',async()=>{
 for(const n of [4,5]) {assert.deepEqual(await as(n,read),[]);await assert.rejects(as(n,()=>add(null,'外人')),/row-level security|TRIP_LIFECYCLE_LOCKED/);}
 await assert.rejects(as(null,()=>add(null,'匿名'),'anon'),/permission denied|row-level security|TRIP_LIFECYCLE_LOCKED/);
 await q('delete from trip_participants where trip_id=$1 and member_id=$2',[trip,id(13)]);
 assert.deepEqual(await as(3,read),[]);await assert.rejects(as(3,()=>add(null,'已離開')),/row-level security|TRIP_LIFECYCLE_LOCKED/);
 await q("update trips set manual_lifecycle='archived' where id=$1",[trip]);
 await assert.rejects(as(2,()=>add(null,'封存後')),/row-level security|TRIP_LIFECYCLE_LOCKED/);
 await q('update trips set manual_lifecycle=null where id=$1',[trip]);
});
test('rollback restores the Phase 1 own-rows-only rule and keeps the data',async()=>{
 await db.exec(await readFile('supabase/phase4/20261226000010_shared_memos.rollback.sql','utf8'));
 await assert.rejects(as(2,()=>add(null,'回復後')),/row-level security/);assert.deepEqual(await as(2,read),['個人2']);
 assert.equal((await q("select 1 from trip_memos where content='共用1改'")).length,1);
});
