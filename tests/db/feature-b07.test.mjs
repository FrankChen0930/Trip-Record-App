import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stagingDatabase} from './staging-bootstrap.mjs';
import {loadLayer,fileSql} from '../../scripts/staging/common.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const trip=id(80);let db;
const q=async(s,a=[])=>(await db.query(s,a)).rows;
async function as(n,fn,role='authenticated'){
 await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(n?{sub:id(n)}:{})]);await db.exec(`set role ${role}`);
 try{return await fn();}finally{await db.exec('reset role');}
}
const read=async(t=trip)=>(await q('select app_preferences_read($1) r',[t]))[0].r;
const shared=async()=>(await q('select app_preferences_shared($1) r',[trip]))[0].r;
const save=async(t,version,values,fields=[],defaultVersion)=>(await q('select app_preferences_write($1,$2,$3,$4,$5) r',[t,version,JSON.stringify(values),fields,defaultVersion??(await read(null)).default_version]))[0].r;
before(async()=>{
 db=await stagingDatabase();for(const f of (await loadLayer('upgrade')).files)await db.exec(await fileSql(f));
 for(let n=1;n<=6;n++){
 await q('insert into auth.users(id,email) values($1,$2)',[id(n),`b07-${n}@example.test`]);
 await q("insert into trip_members(id,nickname,user_id,status) values($1,$2,$3,'active')",[id(n+10),`合成旅伴${n}`,id(n)]);
 }
 await db.exec(`insert into groups(id,name) values('${id(70)}','合成圈'),('${id(71)}','另一圈');insert into group_members(group_id,member_id) values('${id(70)}','${id(11)}'),('${id(70)}','${id(15)}'),('${id(71)}','${id(14)}');`);
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'B07',$2,'2027-01-16','2027-01-20')",[trip,id(70)]));
 await as(1,()=>q("insert into trips(id,name,group_id,start_date,end_date) values($1,'另一趟 B07',$2,'2027-01-16','2027-01-20')",[id(81),id(70)]));
 await db.exec(`insert into trip_participants(trip_id,member_id,kind) values('${trip}','${id(12)}','cross_group'),('${trip}','${id(13)}','one_off');`);
});
after(async()=>{await db?.close();});
test('B07 private defaults, independent override, explicit sharing snapshot, revoke and stale CAS',async()=>{
 await as(1,async()=>{
 assert.deepEqual((await read()).defaults,{});
 await save(null,0,{pace:'慢遊',dietaryNeeds:'私人飲食'});
 let mine=await save(trip,0,{pace:'緊湊'},['pace']);
 assert.deepEqual(mine.effective,{pace:'緊湊',dietaryNeeds:'私人飲食'});
 assert.equal(mine.defaults.pace,'慢遊');
 await assert.rejects(save(trip,0,{},[]),/VERSION_CONFLICT/);
 await save(null,mine.default_version,{pace:'慢遊',dietaryNeeds:'新的私人飲食'});
 assert.equal((await shared())[0].values.pace,'緊湊');
 await save(trip,mine.version,{pace:'緊湊'},[]);
 assert.deepEqual(await shared(),[]);
 mine=await read();await save(trip,mine.version,{pace:'緊湊'},['pace']);
 });
 await as(3,async()=>{assert.deepEqual((await read()).defaults,{});assert.deepEqual((await read()).overrides,{});assert.deepEqual((await shared())[0].values,{pace:'緊湊'});await save(null,0,{dietaryNeeds:'單次同行私人'});});
});
test('B07 inherited disclosure is a snapshot; private default changes and stale defaults never publish',async()=>{
 await as(3,async()=>{
 let r=await read();await save(trip,r.version,{},['dietaryNeeds']);
 await save(null,r.default_version,{dietaryNeeds:'尚未分享的新值'});
 await assert.rejects(save(null,r.default_version,{dietaryNeeds:'過期值'}),/VERSION_CONFLICT/);
 await assert.rejects(save(trip,(await read()).version,{},['dietaryNeeds'],r.default_version),/VERSION_CONFLICT/);
 assert.equal((await shared()).find(v=>v.member_id===id(13)).values.dietaryNeeds,'單次同行私人');
 r=await read();await save(trip,r.version,{},[]);
 });
 await as(2,()=>save(trip,0,{pace:'撤權來源'},['pace']));
});
test('B07 outsider, other circle, spectator, revoked, anon and direct table access denied',async()=>{
 for(const n of [4,5,6])await as(n,async()=>{await assert.rejects(read(),/FORBIDDEN/);await assert.rejects(shared(),/FORBIDDEN/);await assert.rejects(save(trip,0,{}),/FORBIDDEN/);});
 await as(null,async()=>{await assert.rejects(read(),/permission denied/);await assert.rejects(shared(),/permission denied/);await assert.rejects(save(null,0,{}),/permission denied/);},'anon');
 await db.exec(`delete from trip_participants where member_id='${id(12)}';`);
 await as(1,async()=>assert.equal((await shared()).some(v=>v.member_id===id(12)),false));
 await as(2,async()=>{await assert.rejects(read(),/FORBIDDEN/);await assert.rejects(shared(),/FORBIDDEN/);await assert.rejects(save(trip,0,{}),/FORBIDDEN/);});
 await db.exec(`update trip_members set status='suspended' where id='${id(16)}';`);
 await as(6,async()=>{await assert.rejects(read(null),/FORBIDDEN/);await assert.rejects(save(null,0,{}),/FORBIDDEN/);});
 await as(3,async()=>{await assert.rejects(read(id(81)),/FORBIDDEN/);await assert.rejects(save(id(81),0,{}),/FORBIDDEN/);await assert.rejects(q('select app_preferences_shared($1)',[id(81)]),/FORBIDDEN/);await assert.rejects(q('select * from app_preferences.defaults'),/permission denied/);await assert.rejects(q('update app_preferences.trip_values set shared_values=values'),/permission denied/);});
});
test('B07 malformed data and sharing reject atomically, archived read-only but privacy revocation allowed',async()=>{
 await as(1,async()=>{
 const old=await read();
 for(const v of [{unknown:'x'},{pace:null},{pace:123},{pace:'x'.repeat(501)},[]])await assert.rejects(save(trip,old.version,v));
 await assert.rejects(save(trip,old.version,{},['rainBackup']));
 await assert.rejects(save(trip,old.version,{},['unknown']));assert.deepEqual(await read(),old);
 await q("select app_transition_trip($1,'complete',$2,'合成完成')",[trip,(await q('select version from trips where id=$1',[trip]))[0].version]);
 await q("select app_transition_trip($1,'archive',$2,'合成封存')",[trip,(await q('select version from trips where id=$1',[trip]))[0].version]);
 await assert.rejects(save(trip,old.version,{pace:'改動'},[]),/FORBIDDEN/);
 await save(trip,old.version,old.overrides,[]);assert.deepEqual(await shared(),[]);
 });
});
test('B07 replay/rollback preserve private data and explicitly deny anon RPCs',async()=>{
 const path='supabase/phase4/20261226000300_preferences';
 const migration=await readFile(`${path}.sql`,'utf8');await db.exec(migration);await db.exec(migration);
 for(const name of ['app_preferences_read(uuid)','app_preferences_shared(uuid)','app_preferences_write(uuid,integer,jsonb,text[],integer)'])assert.equal((await q('select has_function_privilege($1,$2,$3) ok',['anon',name,'EXECUTE']))[0].ok,false);
 await db.exec(await readFile(`${path}.rollback.sql`,'utf8'));await as(1,()=>assert.rejects(read(),/permission denied/));
 await db.exec(migration);await as(1,async()=>assert.equal((await read()).defaults.dietaryNeeds,'新的私人飲食'));
});
