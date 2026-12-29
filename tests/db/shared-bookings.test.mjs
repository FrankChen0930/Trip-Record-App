import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {pgliteFixture} from '../../scripts/ai-ops/pglite.mjs';
import {urlCases} from '../fixtures/shared-booking-urls.ts';
let db,f,owner,member,stranger,trip,legacyFlight,legacyStay,sourceId;
const sql=n=>readFile('supabase/production/ai/'+n+'.sql','utf8');
const rpc=async(name,args=[]) => (await db.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) value`,args.map(x=>x && typeof x==='object'?JSON.stringify(x):x))).rows[0].value;
async function as(actor,run){
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role:'authenticated'})]);
 await db.exec('set role authenticated');try{return await run();}finally{await db.exec('reset role');}
}
const flight={flight_no:'ZZ123',dep_airport:'TPE',arr_airport:'ICN',dep_terminal:'1',arr_terminal:'2',dep_local:'2035-01-16T08:00',arr_local:'2035-01-16T11:30',dep_tz:'Asia/Taipei',arr_tz:'Asia/Seoul',notes:'PRIVATE-NOTES'};
const stay={name:'合成住宿',address:'合成街',check_in_local:'2035-01-16T15:00',check_out_local:'2035-01-20T11:00',tz:'Asia/Seoul',map_url:'https://www.booking.com/hotel/kr/synthetic.html?aid=123',notes:'PRIVATE-NOTES'};
// RPC's uuid[] must stay an array rather than JSON.
const booking=async(kind,value,id=null,version=null)=>(await db.query('select app_save_travel_booking($1,$2,$3,$4,$5::uuid[]) value',[kind,id,version,JSON.stringify({trip_id:trip,...value}),[owner.member]])).rows[0].value;
const read=()=>rpc('app_mates_shared_summary',[trip]);
const write=(i,patch={},req=randomUUID())=>rpc('app_mates_write',[trip,i.id,i.version,req,'manual',{kind:i.kind,summary:i.summary,status:i.status,assignee:i.assignee,...patch},true]);
before(async()=>{
 f=await pgliteFixture({disposableReal:true,mates:false});db=f.db;[owner,member,,stranger]=f.fixture.actors;trip=f.fixture.trip;
 for(const n of ['01_ai_connect','02_ai_confirmations','03_ai_drafts','04_ai_create','05_ai_expense','06_travel_mates'])await db.exec(await sql(n));
 legacyFlight=await as(owner,()=>booking('flight',flight));legacyStay=await as(owner,()=>booking('stay',stay));
 await as(owner,()=>db.query("insert into booking_private_details(owner_member_id,ref_type,ref_id,booking_code,ticket_url) values($1,'flight_segment',$2,'SECRET-CODE','https://example.test/manage?token=SECRET')",[owner.member,legacyFlight.id]));
 await db.query('delete from trip_participants where trip_id=$1',[trip]);
 const shape=[];
 for(let n=0;n<7;n++){
  const id=randomUUID();shape.push(id);
  await as(owner,()=>db.query("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成相容旅程',$2,'2035-01-16','2035-01-20')",[id,f.fixture.group]));
  if(n<6)await db.query('delete from trip_participants where trip_id=$1',[id]);
 }
 const before=(await db.query('select count(*)::int n from trip_participants where trip_id=any($1::uuid[])',[shape])).rows[0].n;
 assert.equal(before,1);
 await db.exec(await sql('08_shared_bookings'));
 assert.equal((await db.query('select count(*)::int n from trip_participants where trip_id=any($1::uuid[])',[shape])).rows[0].n,before);
 await db.exec(await sql('08_shared_bookings'));
});
after(async()=>db?.close());
test('legacy access and assignee candidates match normal trip visibility, no participant rows manufactured',async()=>{
 await db.query("update trips set visibility='group_shared' where id=$1",[trip]);
 for(const a of [owner,member]) await as(a,async()=>{
  assert.equal((await db.query('select app_can_read_trip($1) allowed',[trip])).rows[0].allowed,true);
  const s=await read();assert.ok(s.participants.some(p=>p.id===member.member));
 });
 await as(stranger,()=>assert.rejects(read(),/MATES_FORBIDDEN/));
 assert.equal((await db.query('select count(*)::int n from trip_participants where trip_id=$1',[trip])).rows[0].n,0);
 await db.query("update trips set visibility='private' where id=$1",[trip]);
 await as(member,()=>assert.rejects(read(),/MATES_FORBIDDEN/));
 await db.query("update trips set visibility='group_shared' where id=$1",[trip]);
});
test('content visibility and participant narrowing apply identically to access and assignees',async()=>{
 const id=randomUUID();
 await as(owner,()=>db.query("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成權限旅程',$2,'2035-01-16','2035-01-20')",[id,f.fixture.group]));
 await db.query('delete from trip_participants where trip_id=$1',[id]);
 const [, , spectator]=f.fixture.actors;
 await db.query("insert into group_members(group_id,member_id,role) values($1,$2,'member') on conflict(group_id,member_id) do nothing",[f.fixture.group,spectator.member]);
 // The owner remains the organizer even when someone else is the first participant.
 for(const visibility of ['private','limited','group_shared']) {
  await db.query('update trips set visibility=$2 where id=$1',[id,visibility]);
  for(const a of [owner,member,spectator,stranger]) {
   const normal=await as(a,()=>rpc('app_trip_shared_content',[id]));
   const allowed=(await db.query('select app_mates.participant($1,$2) ok',[id,a.member])).rows[0].ok;
   assert.equal(allowed,normal!==null,`${visibility}: ${a.member}`);
   if(!allowed)await as(a,async()=>{
    for(const name of ['app_mates_read','app_mates_shared_summary','app_mates_tidy_preview'])await assert.rejects(rpc(name,[id]),/MATES_FORBIDDEN/);
    await assert.rejects(rpc('app_mates_write',[id,null,0,randomUUID(),'manual',{kind:'lodging',summary:{name:'合成住宿',check_in:'2035-01-16',check_out:'2035-01-20'},status:'pending',assignee:null},true]),/MATES_FORBIDDEN/);
   });
  }
 }
 await as(owner,()=>rpc('app_add_trip_participant',[id,member.member]));
 let snapshot=await as(owner,()=>rpc('app_mates_read',[id]));
 assert.ok(snapshot.participants.some(p=>p.id===owner.member));
 assert.ok(snapshot.participants.some(p=>p.id===member.member));
 assert.ok(!snapshot.participants.some(p=>p.id===spectator.member));
 await as(spectator,()=>assert.rejects(rpc('app_mates_read',[id]),/MATES_FORBIDDEN/));
 const value={kind:'lodging',summary:{name:'合成住宿',check_in:'2035-01-16',check_out:'2035-01-20'},status:'pending',assignee:spectator.member};
 await as(owner,()=>assert.rejects(rpc('app_mates_write',[id,null,0,randomUUID(),'manual',value,true]),/MATES_ASSIGNEE/));
 await as(owner,()=>rpc('app_mates_write',[id,null,0,randomUUID(),'manual',{...value,assignee:owner.member},true]));
 // A group admin still needs normal content visibility.
 await db.query("update group_members set role='admin' where group_id=$1 and member_id=$2",[f.fixture.group,spectator.member]);
 snapshot=await as(spectator,()=>rpc('app_mates_read',[id]));
 assert.ok(snapshot.participants.some(p=>p.id===spectator.member));
 await db.query("update trips set visibility='limited' where id=$1",[id]);
 await as(spectator,()=>assert.rejects(rpc('app_mates_read',[id]),/MATES_FORBIDDEN/));
 assert.ok(!(await as(owner,()=>rpc('app_mates_read',[id]))).participants.some(p=>p.id===spectator.member));
 await db.query("update group_members set role='member' where group_id=$1 and member_id=$2",[f.fixture.group,spectator.member]);
 await db.query("update trip_members set status='suspended' where id=$1",[member.member]);
 await as(member,()=>assert.rejects(rpc('app_mates_read',[id]),/MATES_FORBIDDEN/));
 assert.ok(!(await as(owner,()=>rpc('app_mates_read',[id]))).participants.some(p=>p.id===member.member));
 await db.query("update trip_members set status='active' where id=$1",[member.member]);
});
test('legacy tidy preview is public, version-safe, transactional and idempotent',async()=>{
 assert.equal((await as(owner,read)).items.length,0);
 let preview=await as(member,()=>rpc('app_mates_tidy_preview',[trip]));
 assert.ok(preview.some(p=>p.source_id===legacyFlight.id));assert.ok(preview.some(p=>p.source_id===legacyStay.id));
 assert.doesNotMatch(JSON.stringify(preview),/PRIVATE|SECRET|notes|booking_code|ticket_url|price_minor/);
 await as(owner,()=>booking('flight',{...flight,flight_no:'ZZ124'},legacyFlight.id,legacyFlight.version));
 await as(member,()=>assert.rejects(rpc('app_mates_tidy',[trip,preview,randomUUID()]),/MATES_CONFLICT/));
 assert.equal((await as(owner,read)).items.length,1); // update auto-linked the flight
 preview=await as(member,()=>rpc('app_mates_tidy_preview',[trip]));const req=randomUUID();
 const result=await as(member,()=>rpc('app_mates_tidy',[trip,preview,req]));
 assert.deepEqual(await as(member,()=>rpc('app_mates_tidy',[trip,preview,req])),result);
 assert.deepEqual(await as(owner,()=>rpc('app_mates_tidy_preview',[trip])),[]);
 assert.deepEqual(await as(owner,()=>rpc('app_mates_tidy',[trip,[],randomUUID()])),{item_ids:[]});
 const s=await as(owner,read);assert.equal(s.items.filter(i=>i.source_id===legacyStay.id).length,1);
 assert.equal(s.items.find(i=>i.source_id===legacyStay.id).status,'pending');
 assert.equal(s.items.find(i=>i.source_id===legacyStay.id).summary.website_url,'https://www.booking.com/hotel/kr/synthetic.html');
});
test('App booking creates one linked item per source; repeated updates sync without clobbering status or assignee',async()=>{
 const created=await as(owner,()=>booking('flight',flight));sourceId=created.id;
 let i=(await as(member,read)).items.find(i=>i.source_id===sourceId);
 await as(member,()=>write(i,{status:'booked',assignee:member.member}));
 for(let n=0;n<3;n++)await as(owner,async()=>{
  const version=(await db.query('select version from flight_segments where id=$1',[sourceId])).rows[0].version;
  await booking('flight',{...flight,dep_terminal:'3'},sourceId,version);
 });
 const s=await as(member,read);i=s.items.find(i=>i.source_id===sourceId);
 assert.equal(s.items.filter(i=>i.source_id===sourceId).length,1);assert.equal(i.status,'booked');assert.equal(i.assignee,member.member);assert.equal(i.summary.dep_terminal,'3');assert.equal(i.version,3);
 await as(member,()=>assert.rejects(write(i,{summary:{...i.summary,dep_terminal:'4'}}),/MATES_SOURCE_EDIT_REQUIRED/));
 // Source sync increments the same version checked by undo / paste / AI.
 await as(member,()=>assert.rejects(write({...i,version:2}),/MATES_CONFLICT/));
 const share=await as(owner,()=>rpc('app_mates_share',[trip,'flight',sourceId,randomUUID(),i.summary]));assert.equal(share.id,i.id);
});
test('source terminals and missing optional airports allow status/assignee writes, paste, AI and undo',async()=>{
 for(const optional of [{dep_terminal:'Terminal 1'}, {dep_airport:null,arr_airport:null}]) {
  const source=await as(owner,()=>booking('flight',{...flight,...optional}));
  let i=(await as(member,read)).items.find(i=>i.source_id===source.id);
  const summary=i.summary;
  const request=randomUUID();
  const changed=await as(member,()=>write(i,{status:'booked',assignee:member.member},request));
  assert.deepEqual(await as(member,()=>write(i,{status:'booked',assignee:member.member},request)),changed);
  await as(member,()=>rpc('app_mates_undo',[trip,changed.history_id,randomUUID()]));
  i=(await as(member,read)).items.find(x=>x.id===i.id);
  await as(member,()=>rpc('app_mates_write',[trip,i.id,i.version,randomUUID(),'paste',{kind:i.kind,summary,status:'booked',assignee:owner.member},true]));
  i=(await as(member,read)).items.find(x=>x.id===i.id);
  const proposal=await as(member,()=>rpc('app_mates_propose',[trip,i.id,i.version,randomUUID(),{status:'cancelled',assignee:member.member}]));
  assert.equal((await as(member,()=>rpc('app_mates_proposal',[trip,proposal.id,'confirm']))).status,'applied');
  i=(await as(member,read)).items.find(x=>x.id===i.id);
  assert.deepEqual(i.summary,summary);assert.equal(i.status,'cancelled');assert.equal(i.assignee,member.member);
  await as(member,()=>assert.rejects(write(i,{summary:{...summary,name:'更改來源'}}),/MATES_SOURCE_EDIT_REQUIRED/));
  await as(member,()=>assert.rejects(rpc('app_mates_propose',[trip,i.id,i.version,randomUUID(),{summary:{name:'更改來源'}}]),/MATES_SOURCE_EDIT_REQUIRED/));
 }
});
test('normal App-created trip with two flights and one lodging has exactly three shared items',async()=>{
 const appTrip=randomUUID();
 await as(owner,()=>db.query("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成 App 旅程',$2,'2035-01-16','2035-01-20')",[appTrip,f.fixture.group]));
 for(const [kind,payload] of [['flight',flight],['flight',{...flight,flight_no:'ZZ456'}],['stay',stay]])await as(owner,()=>booking(kind,{...payload,trip_id:appTrip}));
 const s=await as(owner,()=>rpc('app_mates_shared_summary',[appTrip]));
 assert.equal(s.items.length,3);assert.equal(new Set(s.items.map(i=>i.source_id)).size,3);
 assert.ok(s.items.every(i=>i.status==='pending' && i.assignee===null));
});
test('existing proposal, cancel, confirm, planner and undo RPCs work on linked hotel property URLs',async()=>{
 let i=(await as(member,read)).items.find(i=>i.source_id===legacyStay.id);
 const originalStatus=i.status;
 const cancelled=await as(member,()=>rpc('app_mates_propose',[trip,i.id,i.version,randomUUID(),{status:'booked'}]));
 await as(member,()=>rpc('app_mates_proposal',[trip,cancelled.id,'cancel']));
 assert.equal((await as(member,read)).items.find(x=>x.id===i.id).version,i.version);
 const p=await as(member,()=>rpc('app_mates_propose',[trip,i.id,i.version,randomUUID(),{status:'booked',assignee:member.member}]));
 const confirmed=await as(member,()=>rpc('app_mates_proposal',[trip,p.id,'confirm']));
 assert.equal(confirmed.status,'applied');
 i=(await as(member,read)).items.find(x=>x.id===i.id);
 assert.equal(i.status,'booked');assert.equal(i.summary.website_url,'https://www.booking.com/hotel/kr/synthetic.html');
 await as(member,()=>rpc('app_mates_undo',[trip,confirmed.result.history_id,randomUUID()]));
 assert.equal((await as(member,read)).items.find(x=>x.id===i.id).status,originalStatus);
 await as(member,()=>assert.rejects(rpc('app_mates_propose',[trip,i.id,i.version+1,randomUUID(),{summary:{name:'不同摘要'}}]),/MATES_SOURCE_EDIT_REQUIRED/));
 const organizer=(await db.query('select organizer_member_id from trips where id=$1',[trip])).rows[0].organizer_member_id;
 const mark=await as(member,()=>rpc('app_mates_planner',[trip,member.member,0,randomUUID()]));
 assert.equal((await as(owner,read)).planner.member_id,member.member);
 assert.equal((await db.query('select organizer_member_id from trips where id=$1',[trip])).rows[0].organizer_member_id,organizer);
 await as(member,()=>rpc('app_mates_undo',[trip,mark.history_id,randomUUID()]));
});
test('AI create_trip with two flights and one lodging produces exactly three public items',async()=>{
 const c=(await db.query("insert into ai_connect.clients(name,redirect_uris) values('合成 AI',array['https://example.test/callback']) returning id")).rows[0].id;
 const g=(await db.query("insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,operations,resource,grant_mode) values($1,$2,$3,'{}',array['create_trip','add_flight','add_lodging','get_shared_summary'],'https://example.test/api/mcp','accessible') returning id",[c,owner.user,owner.member])).rows[0].id;
 const air={flightNumber:'ZZ789',departure:{airport:'TPE',date:'2035-01-16',time:'08:00',timezone:'Asia/Taipei'},arrival:{airport:'ICN',date:'2035-01-16',time:'11:30',timezone:'Asia/Seoul'},status:'tentative'};
 const input={requestId:randomUUID(),name:'合成 AI 旅程',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Seoul',flights:[air,{...air,flightNumber:'ZZ790'}],lodgings:[{name:'合成 AI 住宿',checkIn:'2035-01-16',checkOut:'2035-01-20',timezone:'Asia/Seoul',status:'tentative',url:'https://www.booking.com/hotel/kr/synthetic.html'}]};
 const p=await as(owner,()=>rpc('ai_create_proposal',['prepare',null,g,'create_trip',input]));
 const r=await as(owner,()=>rpc('ai_create_proposal',['confirm',p.id,g,null,null,p.hash,p.version,f.fixture.group]));
 const s=await as(owner,()=>rpc('app_mates_shared_summary',[r.result.tripId]));
 assert.equal(s.items.length,3);assert.equal(s.items.filter(i=>i.kind==='flight').length,2);assert.ok(s.items.every(i=>i.source_id && i.status==='pending'));
 assert.equal(s.items.find(i=>i.kind==='lodging').summary.website_url,'https://www.booking.com/hotel/kr/synthetic.html');
});
test('server URL policy matches unit vectors; unsafe source text and links never reach items or history',async()=>{
 for(const [url,map,expected] of urlCases)assert.equal((await db.query('select app_mates.clean_url($1,$2) value',[url,map])).rows[0].value,expected,url);
 await as(owner,()=>booking('stay',{...stay,name:'passport A12345678',address:'private@example.test',map_url:'https://example.test/manage?token=SECRET'}));
 const s=await as(member,()=>rpc('app_mates_read',[trip]));
 assert.doesNotMatch(JSON.stringify(s),/PRIVATE-NOTES|SECRET|passport|private@example|booking_code|ticket_url|price_minor/);
 assert.ok(s.items.some(i=>i.summary.name==='住宿' && i.summary.address==='' && i.summary.map_url===''));
 await as(stranger,()=>assert.rejects(rpc('app_mates_tidy_preview',[trip]),/MATES_FORBIDDEN/));
});
test('independent PG17 backends edit same version: exactly one conflict',async t=>{
 assert.ok(db.openPeer,'requires real PG17');
 const peers=await Promise.all([db.openPeer(),db.openPeer()]);
 try{
 for(const [n,p] of peers.entries()){await p.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:[owner,member][n].user})]);await p.exec('set role authenticated');}
 const i=(await as(owner,read)).items.find(i=>i.source_id===sourceId);
 const outcomes=await Promise.allSettled(peers.map(p=>p.query('select app_mates_write($1,$2,$3,$4,$5,$6,$7)',[trip,i.id,i.version,randomUUID(),'manual',JSON.stringify({kind:i.kind,summary:i.summary,status:'pending',assignee:null}),true])));
 assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);assert.equal(outcomes.filter(r=>r.status==='rejected' && r.reason.code==='40001').length,1);
 t.diagnostic('PG17_SHARED_BOOKINGS_ONE_VERSION_CONFLICT');
 }finally{await Promise.all(peers.map(p=>p.close()));}
});
test('source delete cancels shared item; rollback preserves source rows and existing summaries',async()=>{
 const item=(await as(owner,read)).items.find(i=>i.source_id===sourceId);
 await db.query('delete from flight_segments where id=$1',[sourceId]);
 assert.equal((await as(member,read)).items.find(i=>i.id===item.id).status,'cancelled');
 const before=(await db.query('select count(*)::int n from flight_segments')).rows[0].n;
 let linked=(await as(owner,read)).items.find(i=>i.source_id===legacyStay.id);
 await as(member,()=>write(linked,{status:'booked',assignee:member.member}));
 linked=(await as(owner,read)).items.find(i=>i.id===linked.id);
 const planner=(await as(owner,read)).planner;
 await as(owner,()=>rpc('app_mates_planner',[trip,owner.member,planner.version,randomUUID()]));
 const plannerBefore=(await as(owner,read)).planner;
 const flightBefore=(await as(owner,read)).items.find(i=>i.source_id===legacyFlight.id);
 await db.exec(await sql('08_shared_bookings.rollback'));
 assert.equal((await db.query('select count(*)::int n from flight_segments')).rows[0].n,before);
 assert.ok((await db.query('select count(*)::int n from app_mates.items')).rows[0].n>0);
 // Source edits while triggers are rolled back must be reconciled on apply.
 await db.query("update lodging_stays set name='合成更新住宿' where id=$1",[legacyStay.id]);
 await db.query("update flight_segments set dep_terminal='Terminal 1' where id=$1",[legacyFlight.id]);
 assert.equal((await db.query('select summary from app_mates.items where id=$1',[linked.id])).rows[0].summary.name,linked.summary.name);
 await db.exec(await sql('08_shared_bookings'));
 const snapshot=await as(owner,read),updated=snapshot.items.find(i=>i.id===linked.id);
 assert.equal(updated.summary.name,'合成更新住宿');assert.equal(updated.status,'booked');assert.equal(updated.assignee,member.member);assert.equal(updated.version,linked.version+1);
 assert.equal(snapshot.items.find(i=>i.id===flightBefore.id).summary.dep_terminal,'Terminal 1');
 assert.deepEqual(snapshot.planner,plannerBefore);
 await db.exec(await sql('08_shared_bookings'));
 assert.deepEqual((await as(owner,read)).items,snapshot.items);
});

test('PG17 apply scrubs stored rejected URLs in items, history and proposals without retaining private values',async()=>{
 assert.ok(db.openPeer,'requires real PG17');
 const good='https://www.booking.com/hotel/kr/synthetic.html';
 const bad='https://example.test/?utm_source=MyBooking';
 const unsafe={name:'合成修復住宿',address:'保留地址',check_in:'2035-01-16',check_out:'2035-01-20',website_url:bad,map_url:'https://maps.google.com/?q=Seoul%2526token%253DSTORED-SECRET'};
 const source=await as(owner,()=>booking('stay',stay));
 const linked=(await as(owner,read)).items.find(i=>i.source_id===source.id);
 const standalone=(await db.query("insert into app_mates.items(trip_id,kind,summary,status,assignee) values($1,'lodging',$2,'booked',$3) returning *",[trip,JSON.stringify(unsafe),member.member])).rows[0];
 await db.query('update app_mates.items set summary=$2 where id=$1',[linked.id,JSON.stringify(unsafe)]);
 const before={...standalone,summary:{...unsafe,map_url:'https://maps.google.com/?q=Seoul',website_url:good}};
 const hid=(await db.query("insert into app_mates.history(trip_id,entity_id,entity_kind,actor,request_id,origin,request,before_data,after_data) values($1,$2,'item',$3,$4,'manual',$5,$6,$7) returning id",[trip,standalone.id,owner.member,randomUUID(),JSON.stringify({value:{summary:unsafe},keep:['unchanged']}),JSON.stringify(before),JSON.stringify(standalone)])).rows[0].id;
 const pid=(await db.query("insert into app_mates.proposals(trip_id,actor,user_id,request_id,item_id,expected_version,input,before_data,value,result) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id",[trip,owner.member,owner.user,randomUUID(),standalone.id,standalone.version,JSON.stringify({patch:{summary:unsafe},keep:42}),JSON.stringify(standalone),JSON.stringify({kind:'lodging',summary:unsafe,status:'booked',assignee:member.member}),JSON.stringify({nested:[{website_url:bad}],keep:true})])).rows[0].id;
 const sourceBefore=(await db.query('select to_jsonb(l) value from lodging_stays l where id=$1',[source.id])).rows[0].value;
 const historyCount=(await db.query('select count(*)::int n from app_mates.history')).rows[0].n;
 await db.query("select set_config('request.jwt.claims','{}',false)");
 await db.exec(await sql('08_shared_bookings'));
 const snapshot=await as(owner,()=>rpc('app_mates_read',[trip]));
 const repaired=snapshot.items.find(i=>i.id===standalone.id);
 assert.deepEqual(repaired,{...standalone,summary:{...unsafe,website_url:'',map_url:''}});
 assert.equal(snapshot.items.find(i=>i.id===linked.id).summary.website_url,good);
 const history=(await db.query('select * from app_mates.history where id=$1',[hid])).rows[0];
 assert.deepEqual(history.before_data,before); // Valid links and all other fields survive verbatim.
 assert.deepEqual(history.after_data,repaired);
 assert.deepEqual(history.request,{value:{summary:repaired.summary},keep:['unchanged']});
 const proposal=(await db.query('select * from app_mates.proposals where id=$1',[pid])).rows[0];
 assert.deepEqual(proposal.before_data,repaired);
 assert.deepEqual(proposal.value.summary,repaired.summary);
 assert.deepEqual(proposal.input,{patch:{summary:repaired.summary},keep:42});
 assert.deepEqual(proposal.result,{nested:[{website_url:''}],keep:true});
 assert.equal(proposal.state,'pending');assert.equal(proposal.expected_version,standalone.version);
 assert.doesNotMatch(JSON.stringify([snapshot,history,proposal]),/MyBooking|STORED-SECRET/);
 assert.deepEqual((await db.query('select to_jsonb(l) value from lodging_stays l where id=$1',[source.id])).rows[0].value,sourceBefore);
 assert.equal((await db.query('select count(*)::int n from app_mates.history')).rows[0].n,historyCount);
 await db.exec(await sql('08_shared_bookings'));
 assert.deepEqual((await as(owner,()=>rpc('app_mates_read',[trip]))).items,snapshot.items);
 // Scrubbed history remains safe when restored by undo.
 await as(owner,()=>rpc('app_mates_undo',[trip,hid,randomUUID()]));
 assert.doesNotMatch(JSON.stringify(await as(owner,read)),/MyBooking|STORED-SECRET/);
});

test('PG17 reapply cancels linked flights and lodging deleted during rollback, preserving source rows',async()=>{
 assert.ok(db.openPeer,'requires real PG17');
 const deleted=[];
 for(const [kind,payload] of [['flight',flight],['stay',stay]]) {
  const source=await as(owner,()=>booking(kind,payload));
  let item=(await as(owner,read)).items.find(i=>i.source_id===source.id);
  await as(member,()=>write(item,{status:'booked',assignee:member.member}));
  item=(await as(owner,read)).items.find(i=>i.id===item.id);
  deleted.push({kind,source,item});
 }
 await db.exec(await sql('08_shared_bookings.rollback'));
 for(const {kind,source} of deleted)await db.query(`delete from ${kind==='flight'?'flight_segments':'lodging_stays'} where id=$1`,[source.id]);
 const sources=async()=> (await db.query("select (select coalesce(jsonb_agg(to_jsonb(f) order by id),'[]') from flight_segments f) flights,(select coalesce(jsonb_agg(to_jsonb(l) order by id),'[]') from lodging_stays l) stays")).rows[0];
 const before=await sources();
 await db.exec(await sql('08_shared_bookings'));
 const snapshot=await as(owner,read);
 for(const {item} of deleted)assert.deepEqual(snapshot.items.find(i=>i.id===item.id),{...item,status:'cancelled',version:item.version+1});
 assert.deepEqual(await sources(),before);
 await db.exec(await sql('08_shared_bookings'));
 assert.deepEqual((await as(owner,read)).items,snapshot.items);
 assert.deepEqual(await sources(),before);
});
