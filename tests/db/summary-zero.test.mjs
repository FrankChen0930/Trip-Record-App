/** Real 06 proposal -> 07/08 upgrade. Runs in PGlite or guarded disposable PG17. */
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {tidyHarness} from '../helpers/mates-panel-harness.ts';
import {pgliteFixture} from '../../scripts/ai-ops/pglite.mjs';
let f,db,owner,stranger,grant;
const sql=n=>readFile(`supabase/production/ai/${n}.sql`,'utf8');
const trips=[];
const rpc=async(name,args=[]) => (await db.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) value`,args.map(x=>x&&typeof x==='object'?JSON.stringify(x):x))).rows[0].value;
async function as(actor,fn){await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role:'authenticated'})]);await db.exec('set role authenticated');try{return await fn();}finally{await db.exec('reset role');}}
const air=(date,from,to)=>({flightNumber:'ZZ101',departure:{airport:from,date,time:'09:00',timezone:from==='TPE'?'Asia/Taipei':'Asia/Seoul'},arrival:{airport:to,date,time:'12:00',timezone:to==='TPE'?'Asia/Taipei':'Asia/Seoul'},status:'tentative'});
const input=(url)=>({requestId:randomUUID(),name:'合成五日行',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Seoul',flights:[air('2035-01-16','TPE','ICN'),air('2035-01-20','ICN','TPE')],lodgings:[{name:'合成旅店',checkIn:'2035-01-16',checkOut:'2035-01-20',timezone:'Asia/Seoul',status:'tentative',...(url?{url}:{})}]});
async function create(url){const p=await as(owner,()=>rpc('ai_create_proposal',['prepare',null,grant,'create_trip',input(url)]));const r=await as(owner,()=>rpc('ai_create_proposal',['confirm',p.id,grant,null,null,p.hash,p.version,f.fixture.group]));return r.result.tripId;}
const preview=trip=>as(owner,()=>rpc('app_mates_tidy_preview',[trip]));
const summary=trip=>as(owner,()=>rpc('app_mates_shared_summary',[trip]));
const tidy=(trip,p,req=randomUUID())=>as(owner,()=>rpc('app_mates_tidy',[trip,p,req]));
before(async()=>{
 f=await pgliteFixture({disposableReal:true,mates:false});db=f.db;[owner,,,stranger]=f.fixture.actors;
 for(const n of ['01_ai_connect','02_ai_confirmations','03_ai_drafts','04_ai_create','05_ai_expense','06_travel_mates'])await db.exec(await sql(n));
 const c=(await db.query("insert into ai_connect.clients(name,redirect_uris) values('合成',array['https://example.test/callback']) returning id")).rows[0].id;
 grant=(await db.query("insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,operations,resource,grant_mode) values($1,$2,$3,'{}',array['create_trip','add_flight','add_lodging'],'https://example.test/api/mcp','accessible') returning id",[c,owner.user,owner.member])).rows[0].id;
 for(let n=0;n<9;n++)trips.push(await create(n===1?'https://example.test/manage?token=SYNTHETIC':n===2?undefined:'https://www.booking.com/hotel/kr/synthetic.html'));
 for(const trip of trips)assert.equal((await summary(trip)).items.length,0);
 await db.query("update trips set legacy_eligible=true,legacy_group_edit=true,visibility='group_shared' where id=$1",[trips[3]]);
 await db.query('delete from trip_participants where trip_id=$1',[trips[3]]);
 await db.query('insert into legacy_trip_access(trip_id,member_id) values($1,$2) on conflict do nothing',[trips[3],owner.member]);
 for(const n of ['07_unified_ai','08_shared_bookings','09_mates_tidy_fix'])await db.exec(await sql(n));
});
after(async()=>{await db?.close();});
test('06-era proposal upgrade: public/unsafe URL, blank optionals, same-name sources, one/zero participants',async()=>{
 for(const trip of trips.slice(0,4)){
  const p=await preview(trip);assert.equal(p.length,3);assert.equal(new Set(p.map(r=>r.source_id)).size,3);
  assert.equal((await summary(trip)).items.length,0); // preview/cancel cannot commit
  const source=async()=> (await db.query('select (select jsonb_agg(to_jsonb(f)) from flight_segments f where trip_id=$1) flights,(select jsonb_agg(to_jsonb(l)) from lodging_stays l where trip_id=$1) lodging',[trip])).rows[0];
  const before=await source(),req=randomUUID(),r=await tidy(trip,p,req);
  assert.equal(new Set(r.item_ids).size,3);assert.deepEqual(await tidy(trip,p,req),r);assert.deepEqual(await preview(trip),[]);
  const snapshot=await summary(trip);assert.equal(snapshot.items.length,3);assert.ok(snapshot.items.every(i=>i.source_id!==i.id));
  assert.deepEqual(await source(),before);
  assert.equal(snapshot.items.find(i=>i.kind==='lodging').summary.website_url,trip===trips[1]||trip===trips[2]?'':'https://www.booking.com/hotel/kr/synthetic.html');
  assert.equal((await db.query('select count(*)::int n from app_mates.history where trip_id=$1',[trip])).rows[0].n,3);
 }
 assert.equal((await db.query('select count(*)::int n from trip_participants where trip_id=$1',[trips[3]])).rows[0].n,0);
});
test('partial tidy adds only missing source IDs without changing existing assignment or status',async()=>{
 const trip=trips[4],p=await preview(trip);
 await as(owner,()=>rpc('app_mates_share',[trip,p[0].kind,p[0].source_id,randomUUID(),p[0].summary]));
 const first=(await summary(trip)).items[0];
 await as(owner,()=>rpc('app_mates_write',[trip,first.id,first.version,randomUUID(),'manual',{kind:first.kind,summary:first.summary,status:'booked',assignee:owner.member},true]));
 const existing=(await summary(trip)).items[0];assert.equal((await preview(trip)).length,2);
 await tidy(trip,await preview(trip));assert.equal((await summary(trip)).items.length,3);
 assert.deepEqual((await summary(trip)).items.find(i=>i.id===existing.id),existing);
});
test('stale preview refuses atomically, stranger/revoked refuse, no cross-trip writes',async()=>{
 const trip=trips[5],p=await preview(trip);
 // Simulate an actual source update; this test is for conflict, never a tidy workaround.
 await db.query('update flight_segments set version=version+1 where id=$1',[p.find(r=>r.kind==='flight').source_id]);
 await assert.rejects(tidy(trip,p),/MATES_CONFLICT/);
 assert.equal((await summary(trip)).items.length,1); // source update auto-syncs only that source
 assert.equal((await db.query('select count(*)::int n from app_mates.tidy_receipts where trip_id=$1',[trip])).rows[0].n,0);
 await as(stranger,()=>assert.rejects(rpc('app_mates_tidy_preview',[trip]),/MATES_FORBIDDEN/));
 await as(stranger,()=>assert.rejects(rpc('app_mates_tidy',[trip,p,randomUUID()]),/MATES_FORBIDDEN/));
 await assert.rejects(tidy(trips[6],await preview(trips[7])),/MATES_CONFLICT/);
 assert.equal((await summary(trips[6])).items.length,0);
});
test('PG17 second connection sees committed receipt/history; concurrent confirms cannot duplicate',async t=>{
 if(!db.openPeer){t.skip('two connections require PG17');return;}
 const trip=trips[6],p=await preview(trip),peers=await Promise.all([db.openPeer(),db.openPeer()]);
 try{
  for(const peer of peers){await peer.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:owner.user,role:'authenticated'})]);await peer.exec('set role authenticated');}
  const req=randomUUID();
  const results=await Promise.allSettled(peers.map(peer=>peer.query('select app_mates_tidy($1,$2,$3) value',[trip,JSON.stringify(p),req])));
  assert.ok(results.every(r=>r.status==='fulfilled'));assert.deepEqual(results[0].value.rows,results[1].value.rows);
  await peers[0].exec('reset role');
  const r=(await peers[0].query('select (select count(*) from app_mates.items where trip_id=$1)::int items,(select count(*) from app_mates.tidy_receipts where trip_id=$1)::int receipts,(select count(*) from app_mates.history where trip_id=$1)::int history',[trip])).rows[0];
  assert.deepEqual(r,{items:3,receipts:1,history:3});
  const other=trips[7],p2=await preview(other);
  await peers[0].exec('set role authenticated');
  const race=await Promise.allSettled(peers.map(peer=>peer.query('select app_mates_tidy($1,$2,$3)',[other,JSON.stringify(p2),randomUUID()])));
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1);assert.equal(race.filter(r=>r.status==='rejected'&&r.reason.code==='40001').length,1);
  assert.equal((await summary(other)).items.length,3);
  t.diagnostic('PG17_SUMMARY_ZERO_COMMIT_RECEIPT_SECOND_CONNECTION');
 }finally{await Promise.all(peers.map(p=>p.close()));}
});
test('post-08 control automatically projects three bookings and has no pending tidy rows',async()=>{
 const trip=await create('https://www.booking.com/hotel/kr/synthetic.html');assert.equal((await summary(trip)).items.length,3);assert.deepEqual(await preview(trip),[]);
});

test('real commit followed by failed read reports saved; reload-only never writes again',async()=>{
 const trip=trips[8];
 const h=tidyHarness(false,false,{preview:()=>as(owner,()=>rpc('app_mates_tidy_preview_v2',[trip])),submit:(p,req)=>tidy(trip,{token:p.token},req),reload:async()=>{throw new Error('SYNTHETIC_READ_FAILURE');}});
 await h.click('整理既有航班與住宿');await h.click('確認整理全部摘要');
 assert.equal((await summary(trip)).items.length,3);
 assert.match(h.text(),/已儲存，重新載入失敗/);assert.equal(h.open(),0);
 await h.click('重新載入摘要');assert.equal(h.writes(),1);
 assert.equal((await db.query('select count(*)::int n from app_mates.tidy_receipts where trip_id=$1',[trip])).rows[0].n,1);
});
test('versioned claim and undo preserve source bookings and every other shared card',async()=>{
 const client=(await db.query("insert into ai_connect.clients(name,redirect_uris) values('合成認領',array['https://example.test/callback']) returning id")).rows[0].id;
 const g=(await db.query("insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,operations,resource,grant_mode,write_mode,unified_activity) values($1,$2,$3,'{}',array['claim_owner','undo_operation','list_activity'],'https://example.test/api/mcp','accessible','direct',true) returning id",[client,owner.user,owner.member])).rows[0].id;
 const trip=trips[0],before=(await summary(trip)).items,item=before.find(i=>i.kind==='flight');assert.equal(item.assignee,null);assert.notEqual(item.id,item.source_id);
 const sources=async()=> (await db.query('select (select jsonb_agg(to_jsonb(f) order by id) from flight_segments f where trip_id=$1) flights,(select jsonb_agg(to_jsonb(l) order by id) from lodging_stays l where trip_id=$1) lodging',[trip])).rows[0];
 const sourceBefore=await sources(),activity=()=>as(owner,()=>rpc('ai_unified_activity',[g,trip]));
 const tripVersion=(await activity()).tripVersion;
 const changed=await as(owner,()=>rpc('ai_unified_operation',['execute',g,'claim_owner',{scope:{tripId:trip,requestId:randomUUID(),expectedVersion:tripVersion},itemId:item.id,expectedVersion:item.version}]));assert.equal(changed.status,'applied');
 assert.equal((await summary(trip)).items.find(i=>i.id===item.id).assignee,owner.member);
 const latestVersion=(await activity()).tripVersion;
 const undo=await as(owner,()=>rpc('ai_unified_operation',['execute',g,'undo_operation',{scope:{tripId:trip,requestId:randomUUID(),expectedVersion:latestVersion},operationId:changed.operationId}]));assert.equal(undo.status,'applied');
 const after=(await summary(trip)).items;assert.equal(after.find(i=>i.id===item.id).assignee,null);
 assert.deepEqual(after.filter(i=>i.id!==item.id),before.filter(i=>i.id!==item.id));assert.deepEqual(await sources(),sourceBefore);
 const history=await activity();assert.ok(history.items.some(i=>i.operationId===changed.operationId));assert.ok(history.items.some(i=>i.operationId===undo.operationId));
});
