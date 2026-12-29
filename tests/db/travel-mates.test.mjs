import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {pgliteFixture} from '../../scripts/ai-ops/pglite.mjs';
let db,f,trip,a,b,owner,flight,stay,privateFlight;
const sql=()=>readFile('supabase/production/ai/06_travel_mates.sql','utf8');
const rpc=async(name,args=[]) => (await db.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) value`,args)).rows[0].value;
async function as(actor,fn) {
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role:'authenticated'})]);
 await db.exec('set role authenticated');
 try{return await fn();}finally{await db.exec('reset role');}
}
const read=()=>rpc('app_mates_read',[trip]);
const value=(kind,summary,status='pending',assignee=null)=>({kind,summary,status,assignee});
const hotel={name:'合成旅店',address:'合成街',check_in:'2035-01-16',check_out:'2035-01-20',map_url:'https://www.google.com/maps/search/SyntheticHotel',website_url:'https://example.test/'};
const air={name:'DEMO101',flight_no:'DEMO101',dep_airport:'TPE',arr_airport:'ICN',dep_terminal:'1',arr_terminal:'2',dep_local:'2035-01-16T08:00',arr_local:'2035-01-16T11:30',dep_tz:'Asia/Taipei',arr_tz:'Asia/Seoul'};
const write=(id,version,payload,origin='manual',request=randomUUID())=>rpc('app_mates_write',[trip,id,version,request,origin,JSON.stringify(payload),true]);
before(async()=>{
 f=await pgliteFixture({disposableReal:true}); db=f.db; trip=f.fixture.trip; owner=f.fixture.actors[0];
 // Ordinary organizer, not group admin: reproduce the current invitation restriction.
 await db.query("update group_members set role='member' where member_id=$1",[owner.member]);
 trip=randomUUID();
 await as(owner,()=>db.query("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成旅伴旅程',$2,'2035-01-16','2035-01-20')",[trip,f.fixture.group]));
 assert.equal((await db.query('select organizer_member_id from trips where id=$1',[trip])).rows[0].organizer_member_id,owner.member);
 await db.exec(await sql());
 await db.exec(await sql()); // Safe migration replay.
 privateFlight=await as(owner,()=>rpc('app_save_travel_booking',['flight',null,null,JSON.stringify({trip_id:trip,flight_no:'DEMO101',dep_airport:'TPE',arr_airport:'ICN',dep_local:'2035-01-16T08:00',arr_local:'2035-01-16T11:30',dep_tz:'Asia/Taipei',arr_tz:'Asia/Seoul',notes:'PRIVATE-NOTES'}),[owner.member]]));
 const wallet=await as(owner,()=>rpc('app_save_travel_booking',['wallet',null,null,JSON.stringify({trip_id:trip,category:'flight',title:'合成私人機票',reservation_status:'reserved',payment_status:'paid',ticket_status:'received'}),[owner.member]]));
 await as(owner,()=>db.query("insert into booking_private_details(owner_member_id,ref_type,ref_id,booking_code,ticket_url) values($1,'wallet_item',$2,'DEMO-SECRET','https://example.test/manage?token=synthetic')",[owner.member,wallet.id]));
 await db.query("insert into auth.identities(user_id,provider,identity_data) values($1,'google',$2)",[f.fixture.actors[3].user,JSON.stringify({email:'stranger@example.test',email_verified:true})]);
 a={user:randomUUID()};b={user:randomUUID()};
 for(const [n,actor] of [a,b].entries()) {
  await db.query('insert into auth.users(id,email) values($1,$2)',[actor.user,`mates-${n}@example.test`]);
  await db.query("insert into auth.identities(user_id,provider,identity_data) values($1,'google',$2)",[actor.user,JSON.stringify({email:`mates-${n}@example.test`,email_verified:true})]);
 }
 // Fixtures are synthetic; no old data is shared by the migration.
 assert.equal((await db.query('select count(*)::int n from app_mates.items')).rows[0].n,0);
});
after(async()=>{await db?.close();});
test('ordinary organizer cannot invite newcomers with legacy RPC; two NEW friends join limited trip links',async()=>{
 await as(owner,async()=>{
  await assert.rejects(rpc('app_create_invitation',[JSON.stringify({type:'trip',tripId:trip,groupId:f.fixture.group}),'quick']),/INVITE_FORBIDDEN/);
 });
 for(const actor of [a,b]) {
  const invite=await as(owner,()=>rpc('app_mates_invite',[trip]));
  const joined=await as(actor,()=>rpc('app_mates_accept',[invite.token]));
  actor.member=joined.memberId;actor.inviteToken=invite.token;
  assert.equal(joined.tripId,trip);
  assert.equal((await as(actor,()=>rpc('app_mates_accept',[invite.token]))).status,'already_joined');
  await as(f.fixture.actors[3],()=>assert.rejects(rpc('app_mates_accept',[invite.token]),/INVITE_FULL/));
 }
 assert.equal((await db.query('select count(*)::int n from group_members where member_id=any($1::uuid[])',[[a.member,b.member]])).rows[0].n,0);
});
test('revocable expiring single-use invite; verified identity and explicit capability required',async()=>{
 const i=await as(owner,()=>rpc('app_mates_invite',[trip]));
 await as(a,()=>assert.rejects(rpc('app_mates_revoke_invite',[i.id]),/MATES_FORBIDDEN/));
 await as(owner,()=>rpc('app_mates_revoke_invite',[i.id]));
 await as(a,()=>assert.rejects(rpc('app_mates_accept',[i.token]),/INVITE_REVOKED/));
 const expired=await as(owner,()=>rpc('app_mates_invite',[trip]));
 await db.query("update invitations set expires_at=clock_timestamp()-interval '1 second' where id=$1",[expired.id]);
 await as(a,()=>assert.rejects(rpc('app_mates_accept',[expired.token]),/INVITE_EXPIRED/));
 await as(f.fixture.actors[3],()=>assert.rejects(read(),/MATES_FORBIDDEN/));
 await as(a,()=>assert.rejects(rpc('app_mates_accept',['https://github.com/synthetic/repository']),/INVITE_INVALID/));
});
test('shared flight claim and existing lodging confirmation are visible to all; wallet, code, private URLs stay private',async()=>{
 flight=await as(owner,()=>rpc('app_mates_share',[trip,'flight',privateFlight.id,randomUUID(),JSON.stringify(air)]));
 // Explicit legacy source sharing; only flight creator / lodging guest qualifies.
 const source=randomUUID();
 await db.query("insert into lodging_stays(id,trip_id,name,check_in_local,check_out_local,tz,map_url,notes) values($1,$2,'合成旅店','2035-01-16 15:00','2035-01-20 11:00','Asia/Seoul','https://example.test/manage?token=synthetic','PRIVATE-NOTES')",[source,trip]);
 await db.query('insert into lodging_stay_members values($1,$2)',[source,owner.member]);
 await as(a,()=>assert.rejects(rpc('app_mates_share',[trip,'lodging',source,randomUUID(),JSON.stringify(hotel)]),/MATES_FORBIDDEN/));
 stay=await as(owner,()=>rpc('app_mates_share',[trip,'lodging',source,randomUUID(),JSON.stringify(hotel)]));
 flight=await as(a,()=>write(flight.id,1,value('flight',air,'pending',a.member)));
 stay=await as(b,()=>write(stay.id,1,value('lodging',hotel,'booked',b.member),'paste'));
 for(const actor of [owner,a,b]) await as(actor,async()=>{
  const r=await read(); assert.equal(r.items.find(i=>i.id===stay.id).status,'booked'); assert.equal(r.items.find(i=>i.id===flight.id).assignee,a.member);
  assert.doesNotMatch(JSON.stringify(r),/DEMO-SECRET|PRIVATE-NOTES|manage\?token|booking_code|passport|e_ticket|price_minor|@example/);
 });
 await as(owner,async()=>{assert.equal((await db.query('select * from wallet_items where trip_id=$1',[trip])).rows.length,1);});
 await as(a,async()=>{
  assert.equal((await db.query('select * from flight_segments where trip_id=$1',[trip])).rows.length,0);
  assert.equal((await db.query('select * from wallet_items where trip_id=$1',[trip])).rows.length,0);
  assert.equal((await db.query('select * from booking_private_details')).rows.length,0);
 });
});
test('planner is a label; does not change organizer, payer, passenger or ticket holders',async()=>{
 const snapshot=async()=>(await db.query(`select jsonb_build_object('trips',(select jsonb_agg(t) from trips t),'passengers',(select jsonb_agg(p) from flight_segment_passengers p),'holders',(select jsonb_agg(h) from wallet_item_holders h),'payments',(select jsonb_agg(e) from trip_expenses e)) value`)).rows[0].value;
 const before=await snapshot();
 const h=await as(a,()=>rpc('app_mates_planner',[trip,b.member,0,randomUUID()]));
 assert.deepEqual(await snapshot(),before);
 assert.equal((await as(b,read)).planner.member_id,b.member);
 await as(a,()=>rpc('app_mates_undo',[trip,h.history_id,randomUUID()]));
 assert.equal((await as(b,read)).planner.member_id,null);
});
test('paste/manual same CAS; proposal replay exact, changed content refused, cancel and undo',async()=>{
 const request=randomUUID();
 const payload=value('lodging',hotel,'cancelled',b.member);
 const result=await as(b,()=>write(stay.id,2,payload,'paste',request));
 assert.deepEqual(await as(b,()=>write(stay.id,2,payload,'paste',request)),result);
 await as(b,()=>assert.rejects(write(stay.id,2,value('lodging',hotel,'booked'),'paste',request),/MATES_REPLAY_MISMATCH/));
 await as(a,()=>assert.rejects(write(stay.id,2,value('lodging',hotel,'booked')),/MATES_CONFLICT/));
 await as(b,()=>rpc('app_mates_undo',[trip,result.history_id,randomUUID()]));
 assert.equal((await as(a,read)).items.find(i=>i.id===stay.id).status,'booked');
 await as(b,()=>assert.rejects(rpc('app_mates_undo',[trip,result.history_id,randomUUID()]),/MATES_CONFLICT/));
 const edit=await as(a,()=>write(stay.id,4,value('lodging',hotel,'cancelled')));
 await as(b,()=>write(stay.id,5,value('lodging',hotel,'pending')));
 await as(a,()=>assert.rejects(rpc('app_mates_undo',[trip,edit.history_id,randomUUID()]),/MATES_CONFLICT/));
});
test('manual creation is idempotent and undo cancels only the shared row; non-owner cannot share old flight',async()=>{
 const request=randomUUID(),payload=value('lodging',{...hotel,name:'第二合成住宿'});
 const created=await as(b,()=>write(null,0,payload,'manual',request));
 assert.deepEqual(await as(b,()=>write(null,0,payload,'manual',request)),created);
 const undo=await as(b,()=>rpc('app_mates_undo',[trip,created.history_id,randomUUID()]));assert.ok(undo.history_id);
 assert.equal((await as(owner,read)).items.find(i=>i.id===created.id).status,'cancelled');
 await as(a,()=>assert.rejects(rpc('app_mates_share',[trip,'flight',privateFlight.id,randomUUID(),JSON.stringify(air)]),/MATES_FORBIDDEN/));
 assert.equal((await db.query('select notes from flight_segments where id=$1',[privateFlight.id])).rows[0].notes,'PRIVATE-NOTES');
});
test('private fields/links rejected before requests or history are stored; direct and anon access denied',async()=>{
 const historyBefore=(await db.query('select count(*)::int n from app_mates.history')).rows[0].n;
 await as(a,async()=>{
  for(const bad of [ {...hotel,description:'付款 NT$ 5000，訂位 ABCDEF'}, {...hotel,description:'(02) 1234-5678'}, {...hotel,website_url:'https://abcdef123456.example.test/'}, {...hotel,website_url:'https://deadbeef.example.test/'}, {...hotel,website_url:'https://a.b.c.d.example.test/'}, {...hotel,email:'secret@example.test'}, {...hotel,map_url:'https://www.google.com/maps/search/Hotel?token=secret'}, {...hotel,website_url:'https://example.test/manage/order'}, {...hotel,website_url:'https://manage.example.test/'}, {...hotel,map_url:'https://www.google.com/maps/place/Hotel#credential'}, {...hotel,website_url:'https://user:secret@example.test/'}, {...hotel,description:'passport A12345678'}, {...hotel,description:'02 1234 5678'}, {...hotel,description:'4111 1111 1111 1111'}, {...hotel,name:'secret@example.test'}, {...hotel,check_in:'2035-01-16T00:00'} ])
   await assert.rejects(write(null,0,value('lodging',bad)),/MATES_/);
  await assert.rejects(write(null,0,value('flight',{...air,dep_terminal:'02 1234 5678'})),/MATES_/);
  await assert.rejects(db.query('select * from app_mates.history'),e=>e.code==='42501');
  await assert.rejects(db.query('update app_mates.items set version=99'),e=>e.code==='42501');
  await assert.rejects(rpc('app_mates_write',[trip,null,0,randomUUID(),'paste',JSON.stringify(value('lodging',hotel)),false]),/MATES_INVALID/);
 });
 assert.equal((await db.query('select count(*)::int n from app_mates.history')).rows[0].n,historyBefore);
 await db.exec('set role anon');
 try {await assert.rejects(read(),e=>e.code==='42501');}finally{await db.exec('reset role');}
 const defs=await db.query("select proconfig from pg_proc where proname like 'app_mates_%'");
 assert.ok(defs.rows.every(r=>r.proconfig.includes('search_path=""')));
 assert.ok((await db.query("select has_function_privilege('anon',oid,'execute') allowed from pg_proc where proname like 'app_mates_%'")).rows.every(r=>!r.allowed));
 assert.equal((await db.query("select has_function_privilege('authenticated','app_mates.participant(uuid,uuid)','execute') allowed")).rows[0].allowed,false);
});
test('PG17 independent backends race on same version: one commit, one conflict',async t=>{
 if(!db.openPeer) {t.diagnostic('PGlite validates sequential CAS; concurrent backends require PG17');return;}
 const peers=await Promise.all([db.openPeer(),db.openPeer()]);
 try {
  for(const [n,p] of peers.entries()) {await p.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:[a,b][n].user})]);await p.exec('set role authenticated');}
  const current=(await as(a,read)).items.find(i=>i.id===stay.id);
  const outcomes=await Promise.allSettled(peers.map(p=>p.query('select app_mates_write($1,$2,$3,$4,$5,$6,$7)',[trip,stay.id,current.version,randomUUID(),'manual',JSON.stringify(value('lodging',hotel,'booked')),true])));
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(outcomes.filter(r=>r.status==='rejected' && r.reason.code==='40001').length,1);
  t.diagnostic('PG17_MATES_TWO_BACKENDS_ONE_VERSION_CONFLICT');
 }finally{await Promise.all(peers.map(p=>p.close()));}
});
test('revocation and account switch immediately deny reads/writes; old assignment projects unassigned',async()=>{
 await as(a,()=>rpc('app_mates_planner',[trip,a.member,2,randomUUID()]));
 await as(owner,()=>rpc('app_remove_trip_participant',[trip,a.member]));
 await as(a,async()=>{
  await assert.rejects(read(),/MATES_FORBIDDEN/);
  await assert.rejects(rpc('app_mates_accept',[a.inviteToken]),/MATES_FORBIDDEN/);
  await assert.rejects(write(flight.id,2,value('flight',air,'booked')),/MATES_FORBIDDEN/);
 });
 await as(b,async()=>{
  const r=await read();assert.equal(r.items.find(i=>i.id===flight.id).assignee,null);assert.equal(r.planner.member_id,null);
  await assert.rejects(write(flight.id,2,value('flight',air,'booked',a.member)),/MATES_ASSIGNEE/);
 });
 await as(f.fixture.actors[3],()=>assert.rejects(read(),/MATES_FORBIDDEN/));
});
test('suspended participant old login loses access and cannot be assigned',async()=>{
 await db.query("update trip_members set status='suspended' where id=$1",[b.member]);
 await as(b,()=>assert.rejects(read(),/MATES_FORBIDDEN/));
 await as(owner,()=>assert.rejects(rpc('app_mates_planner',[trip,b.member,3,randomUUID()]),/MATES_ASSIGNEE/));
 await db.query("update trip_members set status='active' where id=$1",[b.member]);
});

test('PG17 suspension commits while invite acceptance waits, then acceptance refuses',async t=>{
 const invite=await as(owner,()=>rpc('app_mates_invite',[trip]));
 if(!db.openPeer) {
  await db.query("update trip_members set status='suspended' where id=$1",[owner.member]);
  await as(f.fixture.actors[3],()=>assert.rejects(rpc('app_mates_accept',[invite.token]),/INVITE_FORBIDDEN/));
  await db.query("update trip_members set status='active' where id=$1",[owner.member]);return;
 }
 const suspender=await db.openPeer(),acceptor=await db.openPeer();
 try {
  await suspender.exec('begin');
  await suspender.query("update trip_members set status='suspended' where id=$1",[owner.member]);
  await acceptor.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.fixture.actors[3].user})]);
  await acceptor.exec('set role authenticated');
  const pending=acceptor.query('select app_mates_accept($1)',[invite.token]);
  // Prove the accept backend is blocked on the suspension transaction.
  const pid=(await acceptorPid(acceptor)).pid;
  async function acceptorPid() {return {pid:(await db.query("select pid from pg_stat_activity where query='select app_mates_accept($1)' and wait_event_type='Lock' limit 1")).rows[0]?.pid};}
  let blocked=pid;
  for(let n=0;!blocked && n<100;n++) {await new Promise(r=>setTimeout(r,10));blocked=(await acceptorPid()).pid;}
  assert.ok(blocked,'acceptance must wait on suspension lock');
  await suspender.exec('commit');
  await assert.rejects(pending,/INVITE_FORBIDDEN/);
  assert.equal((await db.query('select used_count from invitations where id=$1',[invite.id])).rows[0].used_count,0);
  t.diagnostic('PG17_MATES_SUSPENSION_THEN_ACCEPT_REFUSED');
 } finally {
  await suspender.exec('rollback');
  await Promise.all([suspender.close(),acceptor.close()]);
  await db.query("update trip_members set status='active' where id=$1",[owner.member]);
 }
});

test('rollback preserves bookings and accepted memberships, revokes leftover links',async()=>{
 const count=(await db.query('select count(*)::int n from lodging_stays')).rows[0].n;
 const i=await as(owner,()=>rpc('app_mates_invite',[trip]));
 await db.exec(await readFile('supabase/production/ai/06_travel_mates.rollback.sql','utf8'));
 assert.equal((await db.query('select count(*)::int n from lodging_stays')).rows[0].n,count);
 assert.ok((await db.query('select revoked_at from invitations where id=$1',[i.id])).rows[0].revoked_at);
 assert.equal((await db.query('select count(*)::int n from trip_participants where trip_id=$1 and member_id=$2',[trip,b.member])).rows[0].n,1);
});
