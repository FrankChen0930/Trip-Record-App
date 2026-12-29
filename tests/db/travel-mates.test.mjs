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
 f=await pgliteFixture({disposableReal:true,mates:false}); db=f.db; trip=f.fixture.trip; owner=f.fixture.actors[0];
 // Ordinary organizer, not group admin: reproduce the current invitation restriction.
 await db.query("update group_members set role='member' where member_id=$1",[owner.member]);
 trip=randomUUID();
 await as(owner,()=>db.query("insert into trips(id,name,group_id,start_date,end_date) values($1,'合成旅伴旅程',$2,'2035-01-16','2035-01-20')",[trip,f.fixture.group]));
 assert.equal((await db.query('select organizer_member_id from trips where id=$1',[trip])).rows[0].organizer_member_id,owner.member);
 for(const name of ['01_ai_connect','02_ai_confirmations','03_ai_drafts','04_ai_create','05_ai_expense']) await db.exec(await readFile('supabase/production/ai/'+name+'.sql','utf8'));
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
  for(const bad of [ {...hotel,description:'付款 NT$ 5000，訂位 ABCDEF'}, {...hotel,description:'(02) 1234-5678'}, {...hotel,description:'電話 555-1234'}, {...hotel,description:'500 TWD'}, {...hotel,website_url:'https://abcdef123456.example.test/'}, {...hotel,website_url:'https://deadbeef.example.test/'}, {...hotel,website_url:'https://aBcDeFgHiJkLmN.example.test/'}, {...hotel,website_url:'https://a.b.c.d.example.test/'}, {...hotel,email:'secret@example.test'}, {...hotel,map_url:'https://www.google.com/maps/search/Hotel?token=secret'}, {...hotel,website_url:'https://example.test/manage/order'}, {...hotel,website_url:'https://manage.example.test/'}, {...hotel,map_url:'https://www.google.com/maps/place/Hotel#credential'}, {...hotel,website_url:'https://user:secret@example.test/'}, {...hotel,description:'passport A12345678'}, {...hotel,description:'02 1234 5678'}, {...hotel,description:'4111 1111 1111 1111'}, {...hotel,name:'secret@example.test'}, {...hotel,check_in:'2035-01-16T00:00'} ])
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
test('seven-digit separated phones are rejected; legitimate structured travel values remain valid',async()=>{
 for(const key of ['name','address','description'])for(const text of ['電話 555-1234','555 1234','555.1234','(555)1234','555/1234','555+1234','5551234','12345678']) {
  await assert.rejects(db.query('select app_mates.validate($1,$2::jsonb)',['lodging',JSON.stringify({...hotel,[key]:text})]),/MATES_PRIVATE_OR_INVALID/);
 }
 await db.query('select app_mates.validate($1,$2::jsonb)',['lodging',JSON.stringify({...hotel,check_in:'2027-01-15',check_out:'2027-01-16',description:'集合 14:30，步行 500 公尺'})]);
 await db.query('select app_mates.validate($1,$2::jsonb)',['flight',JSON.stringify({...air,name:'BR 158',flight_no:'BR158',dep_local:'2027-01-15T14:30',arr_local:'2027-01-15T18:30'})]);
});
test('PG17 independent backends race on same version: one commit, one conflict',async t=>{
 if(!db.openPeer) {t.diagnostic('PGlite validates sequential CAS; concurrent backends require PG17');return;}
 const peers=await Promise.all([db.openPeer(),db.openPeer()]);
 try {
  for(const [n,p] of peers.entries()) {await p.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:[a,b][n].user})]);await p.exec('set role authenticated');}
  for(const origin of ['manual','paste']) {
   const current=(await as(a,read)).items.find(i=>i.id===stay.id);
   const outcomes=await Promise.allSettled(peers.map(p=>p.query('select app_mates_write($1,$2,$3,$4,$5,$6,$7)',[trip,stay.id,current.version,randomUUID(),origin,JSON.stringify(value('lodging',hotel,'booked')),true])));
   assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
   assert.equal(outcomes.filter(r=>r.status==='rejected' && r.reason.code==='40001').length,1);
  }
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


test('AI App/WebMCP proposals: pending diff, proposer only, replay, cancel, stale version and undo',async()=>{
 const current=(await as(b,read)).items.find(i=>i.id===stay.id);
 const propose=(actor,request,patch,version=current.version)=>as(actor,()=>rpc('app_mates_propose',[trip,stay.id,version,request,JSON.stringify(patch)]));
 const request=randomUUID(),before=(await db.query('select count(*)::int n from app_mates.history')).rows[0].n;
 const p=await propose(b,request,{status:'cancelled',summary:{description:'合成公開介紹'}});
 assert.equal(p.status,'pending');
 assert.deepEqual(await propose(b,request,{status:'cancelled',summary:{description:'合成公開介紹'}}),p);
 await assert.rejects(propose(b,request,{status:'booked'}),/MATES_REPLAY_MISMATCH/);
 const preview=await as(b,()=>rpc('app_mates_proposal',[trip,p.id,'read']));
 assert.equal(preview.before.version,current.version);assert.equal(preview.value.status,'cancelled');
 await as(owner,()=>assert.rejects(rpc('app_mates_proposal',[trip,p.id,'confirm']),/MATES_FORBIDDEN/));
 assert.equal((await db.query('select count(*)::int n from app_mates.history')).rows[0].n,before);
 const applied=await as(b,()=>rpc('app_mates_proposal',[trip,p.id,'confirm']));
 assert.equal(applied.status,'applied');
 assert.deepEqual(await as(b,()=>rpc('app_mates_proposal',[trip,p.id,'confirm'])),applied);
 const h=(await as(b,read)).history.find(h=>h.id===applied.result.history_id);assert.equal(h.origin,'ai');assert.equal(h.source,'ai');
 await as(b,()=>rpc('app_mates_undo',[trip,h.id,randomUUID()]));
 assert.equal((await as(b,read)).items.find(i=>i.id===stay.id).status,current.status);
 const now=(await as(b,read)).items.find(i=>i.id===stay.id);
 const cancelled=await propose(b,randomUUID(),{status:'booked'},now.version);
 await as(b,()=>rpc('app_mates_proposal',[trip,cancelled.id,'cancel']));
 await as(b,()=>assert.rejects(rpc('app_mates_proposal',[trip,cancelled.id,'confirm']),/MATES_PROPOSAL_EXPIRED/));
 assert.deepEqual((await as(b,read)).items.find(i=>i.id===stay.id),now);
 const stale=await propose(b,randomUUID(),{status:'booked'},now.version);
 await as(owner,()=>write(stay.id,now.version,value('lodging',hotel,'cancelled')));
 await as(b,()=>assert.rejects(rpc('app_mates_proposal',[trip,stale.id,'confirm']),/MATES_CONFLICT/));
 for(const patch of [{summary:{description:'付款 NT$ 5000，訂位 ABCDEF'}},{summary:{notes:'PRIVATE'}},{summary:{website_url:'https://abcdef123456.example.test/'}},{kind:'lodging'}])await assert.rejects(propose(b,randomUUID(),patch,now.version+1),/MATES_/);
 await as(b,()=>assert.rejects(rpc('app_mates_propose',[trip,null,1,randomUUID(),'{"status":"booked"}']),/MATES_INVALID/));
 await as(b,()=>assert.rejects(write(stay.id,now.version+1,value('lodging',hotel),'ai'),/MATES_INVALID/));
});

test('PG17 two AI proposals confirm concurrently: one version wins; exact replay is one history',async t=>{
 const current=(await as(b,read)).items.find(i=>i.id===stay.id);
 const proposals=[];
 for(const actor of [owner,b])proposals.push(await as(actor,()=>rpc('app_mates_propose',[trip,stay.id,current.version,randomUUID(),'{"status":"booked"}'])));
 if(!db.openPeer) {
  await as(owner,()=>rpc('app_mates_proposal',[trip,proposals[0].id,'confirm']));
  await as(b,()=>assert.rejects(rpc('app_mates_proposal',[trip,proposals[1].id,'confirm']),/MATES_CONFLICT/));return;
 }
 const peers=await Promise.all([db.openPeer(),db.openPeer()]);
 try {
  for(const [n,p] of peers.entries()) {await p.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:[owner,b][n].user})]);await p.exec('set role authenticated');}
  const results=await Promise.allSettled(peers.map((p,n)=>p.query("select app_mates_proposal($1,$2,'confirm') value",[trip,proposals[n].id])));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.filter(r=>r.status==='rejected' && r.reason.code==='40001').length,1);
  const winner=results.findIndex(r=>r.status==='fulfilled');
  const repeated=await peers[winner].query("select app_mates_proposal($1,$2,'confirm') value",[trip,proposals[winner].id]);
  assert.deepEqual(repeated.rows[0].value,results[winner].value.rows[0].value);
  t.diagnostic('PG17_MATES_AI_PROPOSALS_ONE_VERSION_CONFLICT');
 }finally{await Promise.all(peers.map(p=>p.close()));}
});

test('remote shared operations use grant scopes and participant DB checks; scoped grant coexists, refresh cannot widen',async t=>{
 const {SharedOperations}=await import('../../lib/ai-ops/shared.ts');
 const {OAuthStore,hashToken,opaqueToken}=await import('../../lib/ai-connect/oauth.ts');
 const {createHash}=await import('node:crypto');
 const client=(await db.query("insert into ai_connect.clients(name,redirect_uris) values('合成協作連線',array['https://callback.example.test/oauth']) returning id")).rows[0].id;
 const insert=async(ops)=>(await db.query("insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,operations,resource) values($1,$2,$3,array[$4]::uuid[],$5,$6) returning id",[client,b.user,b.member,trip,ops,'https://app.example.test/api/mcp'])).rows[0].id;
 const old=await insert(['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','create_trip','add_flight','add_lodging','add_expense']);
 const code=opaqueToken(),verifier='v'.repeat(43);
 const grant=await as(b,()=>rpc('ai_connect_authorize',[client,[trip],['list_trips','get_itinerary','get_shared_summary','propose_shared_update'],'https://app.example.test/api/mcp',hashToken(code),'https://callback.example.test/oauth',createHash('sha256').update(verifier).digest('base64url'),'trips',[]]));
 await db.exec('grant ai_connect_broker to current_user with inherit false,set true');
 const store=new OAuthStore({async transaction(run){await db.exec('begin;set local role ai_connect_broker');try{const r=await run(db);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}});
 const config={resource:'https://app.example.test/api/mcp'};
 const tokens=await store.exchange(new URLSearchParams({grant_type:'authorization_code',client_id:client,resource:config.resource,code,code_verifier:verifier,redirect_uri:'https://callback.example.test/oauth'}),config);
 assert.equal((await db.query('select revoked_at from ai_connect.grants where id=$1',[old])).rows[0].revoked_at,null);
 await assert.rejects(store.exchange(new URLSearchParams({grant_type:'refresh_token',client_id:client,resource:config.resource,refresh_token:tokens.refresh_token,scope:tokens.scope+' add_expense'}),config),/invalid_scope/);
 const transport={rpc:async(name,args={})=>{try{return {data:await as(b,()=>rpc(name,Object.values(args).map(v=>v && typeof v==='object'?JSON.stringify(v):v))),error:null};}catch(e){return {data:null,error:e};}}};
 const service=new SharedOperations(transport,grant),summary=await service.read({tripId:trip});
 assert.deepEqual(Object.keys(summary).sort(),['items','participants','planner','tripId']);
 assert.doesNotMatch(JSON.stringify(summary),/history|invites|PRIVATE|booking_code|@/);
 const current=summary.items.find(i=>i.id===stay.id),input={tripId:trip,itemId:stay.id,expectedVersion:current.version,requestId:randomUUID(),patch:{status:'cancelled'}};
 assert.deepEqual((await transport.rpc('ai_connect_proposals_supported',{})).data,['create_trip','add_flight','add_lodging','add_expense','propose_shared_update']);
 const p=await service.propose(input);
 assert.equal(p.status,'pending');assert.equal((await service.propose(input)).id,p.id);
 await as(owner,()=>assert.rejects(rpc('app_mates_proposal',[trip,p.id,'confirm']),/MATES_FORBIDDEN/));
 const applied=await as(b,()=>rpc('app_mates_proposal',[trip,p.id,'confirm']));
 await as(b,()=>rpc('app_mates_undo',[trip,applied.result.history_id,randomUUID()]));
 const refreshed=(await service.read({tripId:trip})).items.find(i=>i.id===stay.id);
 const cancelled=await service.propose({...input,expectedVersion:refreshed.version,requestId:randomUUID()});
 await as(b,()=>rpc('app_mates_proposal',[trip,cancelled.id,'cancel']));
 await as(b,()=>assert.rejects(rpc('app_mates_proposal',[trip,cancelled.id,'confirm']),/MATES_PROPOSAL_EXPIRED/));
 assert.equal((await service.read({tripId:trip})).items.find(i=>i.id===stay.id).version,refreshed.version);
 const pair=[];for(let n=0;n<2;n++)pair.push(await service.propose({...input,expectedVersion:refreshed.version,requestId:randomUUID()}));
 if(db.openPeer) {
  const peers=await Promise.all([db.openPeer(),db.openPeer()]);
  try {
   for(const peer of peers) {await peer.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:b.user})]);await peer.exec('set role authenticated');}
   const results=await Promise.allSettled(peers.map((peer,n)=>peer.query("select app_mates_proposal($1,$2,'confirm') value",[trip,pair[n].id])));
   assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
   assert.equal(results.filter(r=>r.status==='rejected' && r.reason.code==='40001').length,1);
   t.diagnostic('PG17_MATES_REMOTE_ONE_VERSION_CONFLICT');
  }finally{await Promise.all(peers.map(peer=>peer.close()));}
 } else {
  await as(b,()=>rpc('app_mates_proposal',[trip,pair[0].id,'confirm']));
  await as(b,()=>assert.rejects(rpc('app_mates_proposal',[trip,pair[1].id,'confirm']),/MATES_CONFLICT/));
 }
 const limited=await insert(['get_shared_summary']);
 await assert.rejects(new SharedOperations(transport,limited).propose({...input,requestId:randomUUID()}),/MATES_FORBIDDEN/);
 await db.query('update ai_connect.grants set revoked_at=now() where id=$1',[grant]);
 await assert.rejects(service.read({tripId:trip}),/MATES_FORBIDDEN/);
 await as(b,()=>assert.rejects(rpc('app_mates_proposal',[trip,p.id,'confirm']),/MATES_FORBIDDEN/));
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
