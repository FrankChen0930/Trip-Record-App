/** 04/05-era creation, real PG17 transport and 08 -> 09 regression. */
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {pgliteFixture} from '../../scripts/ai-ops/pglite.mjs';
let db,owner,stranger,grant,f,originalFunction,originalMetadata;
const trips=[],legacyReceipts=[];
const sql=n=>readFile(`supabase/production/ai/${n}.sql`,'utf8');
const rpc=async(name,args=[])=>(await db.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) value`,args.map(x=>x&&typeof x==='object'?JSON.stringify(x):x))).rows[0].value;
async function as(actor,fn){await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role:'authenticated'})]);await db.exec('set role authenticated');try{return await fn();}finally{await db.exec('reset role');}}
const preview=trip=>as(owner,()=>rpc('app_mates_tidy_preview',[trip]));
const preview2=trip=>as(owner,()=>rpc('app_mates_tidy_preview_v2',[trip]));
const tidy=(trip,p,req=randomUUID())=>as(owner,()=>rpc('app_mates_tidy',[trip,p,req]));
const counts=async trip=>(await db.query('select (select count(*) from app_mates.items where trip_id=$1)::int items,(select count(*) from app_mates.history where trip_id=$1)::int history,(select count(*) from app_mates.tidy_receipts where trip_id=$1)::int receipts',[trip])).rows[0];
const air=(date,from,to)=>({flightNumber:'ZZ101',departure:{airport:from,date,time:'09:00',timezone:from==='TPE'?'Asia/Taipei':'Asia/Seoul'},arrival:{airport:to,date,time:'12:00',timezone:to==='TPE'?'Asia/Taipei':'Asia/Seoul'},status:'tentative'});
before(async()=>{
 f=await pgliteFixture({disposableReal:true,mates:false});db=f.db;[owner,,,stranger]=f.fixture.actors;
 // Do not install 06 until AFTER creating all trips with the deployed 04/05 function.
 for(const n of ['01_ai_connect','02_ai_confirmations','03_ai_drafts','04_ai_create','05_ai_expense'])await db.exec(await sql(n));
 const client=(await db.query("insert into ai_connect.clients(name,redirect_uris) values('合成',array['https://example.test/callback']) returning id")).rows[0].id;
 grant=(await db.query("insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,operations,resource,grant_mode) values($1,$2,$3,'{}',array['create_trip','add_flight','add_lodging'],'https://example.test/api/mcp','accessible') returning id",[client,owner.user,owner.member])).rows[0].id;
 for(let n=0;n<9;n++){
  const input={requestId:randomUUID(),name:'合成韓國行',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Seoul',flights:[air('2035-01-16','TPE','ICN'),air('2035-01-20','ICN','TPE')],lodgings:[{name:'合成旅店 é é 😀',address:'合成街'.repeat(60),checkIn:'2035-01-16',checkOut:'2035-01-20',timezone:'Asia/Seoul',status:'tentative',url:n%2?'https://example.test/manage?token=SYNTHETIC':'https://www.booking.com/hotel/kr/synthetic.html?aid=123&utm_source=local'}]};
  const p=await as(owner,()=>rpc('ai_create_proposal',['prepare',null,grant,'create_trip',input]));
  const r=await as(owner,()=>rpc('ai_create_proposal',['confirm',p.id,grant,null,null,p.hash,p.version,f.fixture.group]));
  const trip=r.result.tripId;trips.push(trip);
  assert.equal((await db.query('select count(*)::int n from trip_participants where trip_id=$1',[trip])).rows[0].n,1);
  assert.equal((await db.query('select bool_and(created_by=$2) owner from flight_segments where trip_id=$1',[trip,owner.member])).rows[0].owner,true);
  // Valid source shapes the create schema cannot express (it only accepts HH:mm).
  await db.query("update flight_segments set dep_local=dep_local::date + time '09:00:37.123456+08:00',arr_local=arr_local::date + time '12:00:59+09:00',dep_terminal=null,notes=$2 where trip_id=$1",[trip,'合成私人說明'.repeat(100)]);
  await db.query("update lodging_stays set total_price_minor=$2::bigint,currency='KRW',free_cancel_until='2035-01-15T12:34:56+09:00',notes=null where trip_id=$1",[trip,n===0?'9007199254740993':'123456']);
 }
 for(const n of ['06_travel_mates','07_unified_ai','08_shared_bookings'])await db.exec(await sql(n));
 originalMetadata=(await db.query("select proacl::text,proowner,prosecdef,proconfig from pg_proc where oid='public.app_mates_tidy(uuid,jsonb,uuid)'::regprocedure")).rows[0];
 originalFunction=(await db.query("select pg_get_functiondef('public.app_mates_tidy(uuid,jsonb,uuid)'::regprocedure) definition")).rows[0].definition;
});
after(async()=>db?.close());
test('08 unchanged 04/05 rows survive exact JS JSON round trip; all summaries are text/null',async()=>{
 for(const trip of trips.slice(0,2)){
  const p=await preview(trip);assert.equal(p.length,3);assert.deepEqual(await counts(trip),{items:0,history:0,receipts:0});
  assert.ok(p.every(r=>Object.values(r.summary).every(v=>typeof v==='string'||v===null)));
  const roundTrip=JSON.parse(JSON.stringify(p));
  const req=randomUUID(),result=await tidy(trip,roundTrip,req);assert.equal(result.item_ids.length,3);
  legacyReceipts.push({trip,p:roundTrip,req,result});
  assert.deepEqual(await counts(trip),{items:3,history:3,receipts:1});
 }
});
test('08 rejects client object mutation with no source change (synthetic, not observed UI behavior)',async()=>{
 const trip=trips[2],p=await preview(trip);p[0].summary.extra='synthetic UI metadata';
 await assert.rejects(tidy(trip,p),/MATES_CONFLICT/);assert.deepEqual(await counts(trip),{items:0,history:0,receipts:0});
});

test('08 successful preview can hit a write-only trigger error, atomically (synthetic fault)',async()=>{
 const trip=trips[2],p=await preview(trip);
 await db.exec("create function app_mates.test_write_failure() returns trigger language plpgsql as $$ begin raise exception 'SYNTHETIC_WRITE_FAILURE' using errcode='23514'; end $$; create trigger test_write_failure before insert on app_mates.history for each row execute function app_mates.test_write_failure();");
 try{await assert.rejects(tidy(trip,p),e=>e.code==='23514');}
 finally{await db.exec('drop trigger test_write_failure on app_mates.history; drop function app_mates.test_write_failure()');}
 assert.deepEqual(await counts(trip),{items:0,history:0,receipts:0});
});
test('PG17 08 preview can succeed while confirm waits for locks and times out without writing',async t=>{
 if(!db.openPeer){t.skip('PG17 required');return;}
 const trip=trips[2],peer=await db.openPeer();
 try{
  await peer.exec('begin');await peer.query('select id from trips where id=$1 for update',[trip]);
  const p=await preview(trip);assert.equal(p.length,3);
  await db.exec("set lock_timeout='100ms'");
  await assert.rejects(tidy(trip,p),e=>e.code==='55P03');
  assert.deepEqual(await counts(trip),{items:0,history:0,receipts:0});
 }finally{await db.exec('reset lock_timeout');await peer.exec('rollback');await peer.close();}
});
test('09 digest confirm uses only server snapshot; ignores rendered object metadata and replays receipt',async()=>{
 await db.exec(await sql('09_mates_tidy_fix'));
 for(const r of legacyReceipts)assert.deepEqual(await tidy(r.trip,r.p,r.req),r.result);
 const trip=trips[2],p=await preview2(trip),req=randomUUID();assert.equal(p.rows.length,3);assert.match(p.token,/^[a-f0-9]{64}$/);
 p.rows[0].summary.extra='synthetic UI metadata';
 const result=await tidy(trip,{token:p.token},req);assert.equal(result.item_ids.length,3);
 assert.deepEqual(await tidy(trip,{token:p.token},req),result);
 await assert.rejects(tidy(trip,{token:'0'.repeat(64)},req),/MATES_REPLAY_MISMATCH/);
 assert.deepEqual(await counts(trip),{items:3,history:3,receipts:1});
});
test('09 source version, candidate addition/removal and cross-trip token remain conflicts',async()=>{
 const trip=trips[3],p=await preview2(trip);
 await db.query('update flight_segments set version=version+1 where id=$1',[p.rows[0].source_id]);
 await assert.rejects(tidy(trip,{token:p.token}),/MATES_CONFLICT/);
 await assert.rejects(tidy(trips[4],{token:p.token}),/MATES_CONFLICT/);
 assert.deepEqual(await counts(trips[4]),{items:0,history:0,receipts:0});
 const current=await preview2(trips[4]);
 await db.exec('alter table flight_segments disable trigger shared_booking_sync');
 await db.query("insert into flight_segments(trip_id,flight_no,dep_airport,arr_airport,dep_local,arr_local,dep_tz,arr_tz,created_by) values($1,'ZZ202','TPE','ICN','2035-01-16T09:00','2035-01-16T12:00','Asia/Taipei','Asia/Seoul',$2)",[trips[4],owner.member]);
 await db.exec('alter table flight_segments enable trigger shared_booking_sync');
 await assert.rejects(tidy(trips[4],{token:current.token}),/MATES_CONFLICT/);
 const rem=await preview2(trips[5]);await db.query('delete from flight_segments where id=$1',[rem.rows[0].source_id]);
 await assert.rejects(tidy(trips[5],{token:rem.token}),/MATES_CONFLICT/);
});
test('09 preview/confirm permission and participant flag match; revoke between them refuses',async()=>{
 const trip=trips[6],p=await preview2(trip);
 await db.query('delete from trip_participants where trip_id=$1',[trip]);
 assert.equal((await preview2(trip)).rows.length,3); // organizer shortcut, no participant row required
 for(const locked of [false,true])await db.query('select app_mates.assert_participant($1,$2)',[trip,locked]);
 await db.query("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'group_member')",[trip,owner.member]);
 await as(stranger,()=>assert.rejects(rpc('app_mates_tidy_preview_v2',[trip]),/MATES_FORBIDDEN/));
 await as(stranger,()=>assert.rejects(rpc('app_mates_tidy',[trip,{token:p.token},randomUUID()]),/MATES_FORBIDDEN/));
 await db.query("update trip_members set status='suspended' where id=$1",[owner.member]);
 try{await assert.rejects(tidy(trip,{token:p.token}),/MATES_FORBIDDEN/);}finally{await db.query("update trip_members set status='active' where id=$1",[owner.member]);}
 assert.deepEqual(await counts(trip),{items:0,history:0,receipts:0});
});
test('PG17 simultaneous same/different digest requests serialize and receipt is visible on another backend',async t=>{
 if(!db.openPeer){t.skip('PG17 required');return;}
 const peers=await Promise.all([db.openPeer(),db.openPeer()]);
 try{
  for(const peer of peers){await peer.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:owner.user,role:'authenticated'})]);await peer.exec('set role authenticated');}
  for(const [trip,same] of [[trips[6],true],[trips[7],false]]){
   const p=await preview2(trip),req=randomUUID();
   const results=await Promise.allSettled(peers.map(peer=>peer.query('select app_mates_tidy($1,$2,$3)',[trip,JSON.stringify({token:p.token}),same?req:randomUUID()])));
   assert.equal(results.filter(r=>r.status==='fulfilled').length,same?2:1);
   if(!same)assert.equal(results.find(r=>r.status==='rejected').reason.code,'40001');
   assert.deepEqual(await counts(trip),{items:3,history:3,receipts:1});
  }
 }finally{await Promise.all(peers.map(p=>p.close()));}
});
test('09 rollback restores exact 08 function and ACL; legacy callers still work after reapply',async()=>{
 const signature="'public.app_mates_tidy(uuid,jsonb,uuid)'::regprocedure";
 await db.exec(await sql('09_mates_tidy_fix.rollback'));
 const restored=(await db.query(`select pg_get_functiondef(${signature}) definition`)).rows[0].definition;
 assert.equal(restored,originalFunction);
 assert.deepEqual((await db.query(`select proacl::text,proowner,prosecdef,proconfig from pg_proc where oid=${signature}`)).rows[0],originalMetadata);
 assert.equal((await db.query("select to_regprocedure('public.app_mates_tidy_preview_v2(uuid)') is null gone")).rows[0].gone,true);
 await db.exec(await sql('09_mates_tidy_fix'));await db.exec(await sql('09_mates_tidy_fix'));
 const trip=trips[8],p=await preview(trip);assert.equal((await tidy(trip,p)).item_ids.length,3);
});
