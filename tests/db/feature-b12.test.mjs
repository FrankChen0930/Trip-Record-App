import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stagingDatabase} from './staging-bootstrap.mjs';
import {loadLayer,fileSql} from '../../scripts/staging/common.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const trip=id(80);let db,route;
const q=async(s,a=[])=>(await db.query(s,a)).rows;
async function as(n,fn,role='authenticated'){
 await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(n?{sub:id(n)}:{})]);await db.exec(`set role ${role}`);
 try{return await fn();}finally{await db.exec('reset role');}
}
const legs=[{mode:'walk',minutes:5,timing:'estimate'},{mode:'train',minutes:25,timing:'timetable',route:'合成一號線',verifiedOn:'2026-12-26'},{mode:'transfer',minutes:7,timing:'estimate'},{mode:'train',minutes:30,timing:'timetable'},{mode:'wait',minutes:3,timing:'unknown'}];
const input={mode:'train',route_no:'B12 合成路線',detailed:true,legs};
const save=async(value=input,r=route,t=trip)=>(await q('select app_save_transport($1,$2,$3,$4) r',[t,r?.id??null,r?.version??null,JSON.stringify(value)]))[0].r;
const read=async(t=trip)=>q('select * from transport_segments where trip_id=$1',[t]);
before(async()=>{
 db=await stagingDatabase();for(const f of (await loadLayer('upgrade')).files)await db.exec(await fileSql(f));
 for(let n=1;n<=6;n++){
 await q('insert into auth.users(id,email) values($1,$2)',[id(n),`b12-${n}@example.test`]);
 await q("insert into trip_members(id,nickname,user_id,status) values($1,$2,$3,'active')",[id(n+10),`合成旅伴${n}`,id(n)]);
 }
 await db.exec(`insert into groups(id,name) values('${id(70)}','合成圈'),('${id(71)}','另一圈');insert into group_members(group_id,member_id) values('${id(70)}','${id(11)}'),('${id(71)}','${id(14)}');`);
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'B12',$2,'2027-01-16','2027-01-20')",[trip,id(70)]));
 await db.exec(`insert into trip_participants(trip_id,member_id,kind) values('${trip}','${id(12)}','cross_group'),('${trip}','${id(13)}','one_off'),('${trip}','${id(16)}','one_off');`);
});
after(async()=>{await db?.close();});
test('B12 ordered walk/two trains/transfer/wait persist; stale version cannot partially change route',async()=>{
 await as(1,async()=>{
 assert.equal((await q('select default_transport from trips where id=$1',[trip]))[0].default_transport,null);
 route=await save();assert.deepEqual(route.legs,legs);assert.equal(route.legs.reduce((s,l)=>s+l.minutes,0),70);
 const old=route;route=await save({...input,legs:legs.toReversed()});
 await assert.rejects(save(input,old),/VERSION_CONFLICT/);assert.deepEqual((await read())[0].legs,legs.toReversed());
 route=await save(input);
 });
 await as(3,async()=>{assert.deepEqual((await read())[0].legs,legs);route=await save();});
 await as(2,async()=>assert.deepEqual((await read())[0].legs,legs));
});
test('B12 simple choice and unknown preserve intent; invalid route data rolls back atomically',async()=>{
 await as(1,async()=>{
 const simple=await save({mode:'metro'} ,null);assert.equal(simple.mode,'metro');assert.equal(simple.detailed,false);assert.deepEqual(simple.legs,[]);
 const unknown=await save({},null);assert.equal(unknown.mode,'unknown');
 for(const value of [{...input,legs:[]},{...input,legs:Array(51).fill(legs[0])},{...input,legs:{}},{...input,legs:[{...legs[0],mode:'spaceship'}]},{...input,legs:[{...legs[0],minutes:-1}]},{...input,legs:[{...legs[0],minutes:1.5}]},{...input,legs:[{...legs[0],minutes:'5'}]},{...input,legs:[{...legs[0],verifiedOn:'2026-02-30'}]},{...input,legs:[{...legs[0],timing:'unknown',verifiedOn:'2026-12-26'}]},{...input,legs:[{...legs[0],seat:'private'}]},{...input,detailed:false},{...input,trip_id:id(81)},{...input,mode:'spaceship'}]){
 const before=await read();await assert.rejects(save(value));assert.deepEqual(await read(),before);
 }
 const missing=await save({...input,legs:[{mode:'unknown',minutes:null,timing:'unknown'}]},null);assert.equal(missing.legs[0].minutes,null);
 // Existing simple REST clients retain their column grants and RLS.
 await q("insert into transport_segments(trip_id,mode) values($1,'walk')",[trip]);
 await assert.rejects(q("update transport_segments set legs='[]' where id=$1",[route.id]),/permission denied/);
 });
});
test('B12 outsider, other circle, revoked and suspended one-off denied; one-off cannot cross trips; anon denied',async()=>{
 for(const n of [4,5])await as(n,async()=>{assert.deepEqual(await read(),[]);await assert.rejects(save(),/FORBIDDEN/);});
 await as(null,async()=>{await assert.rejects(save(),/permission denied/);await assert.rejects(read(),/permission denied/);},'anon');
 await db.exec(`delete from trip_participants where trip_id='${trip}' and member_id='${id(12)}';update trip_members set status='suspended' where id='${id(16)}';`);
 for(const n of [2,6])await as(n,async()=>{assert.deepEqual(await read(),[]);await assert.rejects(save(),/FORBIDDEN/);});
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'另一趟',$2,'2027-01-16','2027-01-20')",[id(81),id(70)]));
 await as(3,async()=>{assert.deepEqual(await read(id(81)),[]);await assert.rejects(save(input,route,id(81)),/FORBIDDEN/);});
});
test('B12 archive immutable, idempotent replay and rollback preserve data, EXECUTE is explicit',async()=>{
 await as(1,async()=>{
 const version=async()=>(await q('select version from trips where id=$1',[trip]))[0].version;
 await q("select app_transition_trip($1,'complete',$2,'合成完成')",[trip,await version()]);
 await q("select app_transition_trip($1,'archive',$2,'合成封存')",[trip,await version()]);
 assert.ok((await read()).length);await assert.rejects(save(),/FORBIDDEN/);
 });
 const migration=await readFile('supabase/phase4/20261226000400_detailed_transport.sql','utf8');await db.exec(migration);await db.exec(migration);
 assert.equal((await q("select has_function_privilege('anon','app_save_transport(uuid,uuid,integer,jsonb)','EXECUTE') ok"))[0].ok,false);
 await db.exec(await readFile('supabase/phase4/20261226000400_detailed_transport.rollback.sql','utf8'));
 await as(1,()=>assert.rejects(save(),/permission denied/));assert.deepEqual((await q('select legs from transport_segments where id=$1',[route.id]))[0].legs,legs);
 await db.exec(migration);await as(3,async()=>assert.deepEqual((await read()).find(r=>r.id===route.id).legs,legs));
});
