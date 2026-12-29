import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {pgliteFixture} from '../../scripts/ai-ops/pglite.mjs';
import {executeRead} from '../../lib/ai-ops/service.ts';
import {SupabaseReadPort} from '../../lib/ai-ops/port.ts';
import {SupabaseRepository} from '../../lib/server/repository.ts';
import {OAuthStore,hashToken,opaqueToken,enabledOperations} from '../../lib/ai-connect/oauth.ts';
import {runOperation} from '../../lib/ai-connect/operations.ts';
import {consentPreview,oauthEndpoint} from '../../lib/ai-connect/http.ts';
import {tier2Operations} from '../../lib/ai-connect/unified-input.ts';
let f,db,owner,client,oldGrant,oldClient,oldExpiry,oldMates,oldActivity;
const config={issuer:'https://synthetic.invalid',resource:'https://synthetic.invalid/api/mcp',redirects:['https://callback.example.test/oauth']};
const verifier='v'.repeat(43),challenge=createHash('sha256').update(verifier).digest('base64url');
async function rpc(name,args,actor=owner,conn=db){
 await conn.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role:'authenticated'})]);
 await conn.exec('set role authenticated');
 try{return (await conn.query(`select public.${name}(${Object.keys(args).map((k,n)=>`${k}=>$${n+1}`).join(',')}) value`,Object.values(args).map(v=>v && typeof v==='object' && !Array.isArray(v)?JSON.stringify(v):v))).rows[0].value;}finally{await conn.exec('reset role');}
}
async function grant(write='direct',ops=['list_trips','get_itinerary','list_activity','create_trip','add_flight','add_lodging','add_candidates','create_plan_draft','add_itinerary_item','update_itinerary_item','undo_operation','add_expense','assign_owner','claim_owner','set_planner','set_booking_status','update_flight','update_lodging'],actor=owner,clientId=client){
 const code=opaqueToken();
 const id=await rpc('ai_connect_authorize',{p_client:clientId,p_trips:[],p_operations:ops,p_resource:config.resource,p_hash:hashToken(code),p_redirect:config.redirects[0],p_challenge:challenge,p_mode:'accessible',p_excluded:[],p_write_mode:write},actor);
 await db.query('update ai_connect.codes set used=true where hash=$1',[hashToken(code)]);
 await db.query('select public.ai_connect_activate($1)',[hashToken(code)]);
 return id;
}
const input=(trip,name='合成景點')=>({scope:{tripId:trip,requestId:randomUUID()},candidates:[{clientRef:'a',name,category:'restaurant'}],selectedRefs:['a']});
const op=(g,name,i,actor=owner,conn=db)=>rpc('ai_unified_operation',{p_action:'execute',p_grant:g,p_operation:name,p_input:i},actor,conn);
const undo=(g,trip,id)=>op(g,'undo_operation',{scope:{tripId:trip,requestId:randomUUID()},operationId:id});
before(async()=>{
 f=await pgliteFixture({disposableReal:true,mates:true,extras:false});db=f.db;owner=f.fixture.actors[0];
 await db.exec('grant ai_connect_broker to current_user with inherit false,set true');
 oldClient=(await db.query("insert into ai_connect.clients(name,redirect_uris) values('合成舊連線',array['https://callback.example.test/oauth']) returning id")).rows[0].id;
 oldGrant=(await db.query("insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,operations,resource,grant_mode) values($1,$2,$3,$4,array['list_trips'],'https://synthetic.invalid/api/mcp','trips') returning id,expires_at",[oldClient,owner.user,owner.member,[f.fixture.trip]])).rows[0];oldExpiry=oldGrant.expires_at;
 oldMates=(await db.query("insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,operations,resource,grant_mode) values($1,$2,$3,'{}',array['list_trips','get_itinerary','get_shared_summary','propose_shared_update'],'https://synthetic.invalid/api/mcp','accessible') returning id,expires_at",[oldClient,owner.user,owner.member])).rows[0];
 oldActivity=(await db.query("insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,operations,resource) values($1,$2,$3,$4,array['list_activity'],'https://synthetic.invalid/api/mcp') returning id",[oldClient,owner.user,owner.member,[f.fixture.trip]])).rows[0];
 await db.exec(await readFile(new URL('../../supabase/production/ai/07_unified_ai.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../../supabase/production/ai/08_shared_bookings.sql',import.meta.url),'utf8'));
 client=(await db.query("insert into ai_connect.clients(name,redirect_uris) values('合成 unified',array['https://callback.example.test/oauth']) returning id")).rows[0].id;
});
after(async()=>db?.close());
test('new consent accessible infinite direct; Import remains off; candidate retry, activity, undo and mismatch',async()=>{
 const g=await grant(),i=input(f.fixture.trip),r=await op(g,'add_candidates',i);
 assert.equal((await db.query('select expires_at,write_mode,grant_mode from ai_connect.grants where id=$1',[g])).rows[0].expires_at,Infinity);
 assert.equal((await db.query('select enabled from app_import.state')).rows[0].enabled,false);
 assert.equal(r.status,'applied');assert.equal(r.createdIds.length,1);
 const appClient=f.client('organizer'),ctx={userId:owner.user,memberId:owner.member,repository:new SupabaseRepository(appClient),channel:'human',now:()=>new Date().toISOString()};
 const visible=await executeRead(ctx,new SupabaseReadPort(appClient),{operation:'list_candidates',tripId:f.fixture.trip,limit:50});assert.equal(visible.ok,true);assert.ok(visible.data.items.some(c=>c.id===r.createdIds[0]));
 assert.deepEqual(await op(g,'add_candidates',i),r);
 await assert.rejects(op(g,'add_candidates',{...i,candidates:[{clientRef:'a',name:'不同',category:'restaurant'}]}),/IDEMPOTENCY_CONTENT_CONFLICT/);
 const a=await rpc('ai_unified_activity',{p_grant:g,p_trip:f.fixture.trip});
 const activity=a.items.find(x=>x.operationId===r.operationId);assert.equal(activity.actor.clientId,client);assert.equal(activity.changes.find(c=>c.table==='trip_bucket_list').after.title,'合成景點');
 await undo(g,f.fixture.trip,r.operationId);
 assert.equal((await db.query('select count(*)::int n from trip_bucket_list where id=$1',[r.createdIds[0]])).rows[0].n,0);
});
test('propose candidates and inactive drafts work without enabling Import',async()=>{
 const g=await grant('propose'),i=input(f.fixture.trip),p=await op(g,'add_candidates',i);
 assert.equal(p.status,'pending');
 const r=await rpc('ai_unified_operation',{p_action:'confirm',p_id:p.authorizationId});
 const active=(await db.query('select active_plan_id from trips where id=$1',[f.fixture.trip])).rows[0].active_plan_id;
 const d=await op(g,'create_plan_draft',{scope:{tripId:f.fixture.trip,requestId:randomUUID()},name:'合成草案',active:false,placements:[{candidateId:r.createdIds[0],day:1,start:'10:00',end:'11:00'}]});
 const result=await rpc('ai_unified_operation',{p_action:'confirm',p_id:d.authorizationId});assert.ok(result.draftId);
 assert.equal((await db.query('select active_plan_id from trips where id=$1',[f.fixture.trip])).rows[0].active_plan_id,active);
 assert.equal((await db.query('select enabled from app_import.state')).rows[0].enabled,false);
 await undo(await grant(),f.fixture.trip,result.operationId);
});
test('later mate edit refuses undo even when values are restored',async()=>{
 const g=await grant(),r=await op(g,'add_candidates',input(f.fixture.trip));
 await db.query("update trip_bucket_list set title='合成後續編輯' where id=$1",[r.createdIds[0]]);
 await assert.rejects(undo(g,f.fixture.trip,r.operationId),/UNDO_CONFLICT/);
});
test('unified collaboration undo reports UNDO_CONFLICT after another mate edits the item',async()=>{
 const g=await grant(),mate=f.fixture.actors[1],other=await grant('direct',undefined,mate);
 const added=await op(g,'add_lodging',{scope:{tripId:f.fixture.trip,requestId:randomUUID()},lodging:lodging()});
 const item=async()=>(await rpc('app_mates_read',{p_trip:f.fixture.trip})).items.find(x=>x.source_id===added.createdIds[0]);
 let current=await item();
 const change=await op(g,'set_booking_status',{scope:{tripId:f.fixture.trip,requestId:randomUUID()},itemId:current.id,expectedVersion:current.version,status:'booked'});
 current=await item();
 await op(other,'set_booking_status',{scope:{tripId:f.fixture.trip,requestId:randomUUID()},itemId:current.id,expectedVersion:current.version,status:'pending'},mate);
 await assert.rejects(undo(g,f.fixture.trip,change.operationId),/UNDO_CONFLICT/);
 assert.equal((await item()).status,'pending');
});
test('normal create and new trip become visible; read-only cannot write; revoke and suspension refuse replay',async()=>{
 const g=await grant(),r=await op(g,'create_trip',{requestId:randomUUID(),name:'合成新旅程',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Taipei'});
 assert.ok((await rpc('ai_connect_effective_trips',{p_grant:g})).includes(r.tripId));
 const i=input(r.tripId),applied=await op(g,'add_candidates',i);
 await rpc('ai_connect_revoke',{p_grant:g});await assert.rejects(op(g,'add_candidates',i),/FORBIDDEN/);
 const ro=await grant('read_only');await assert.rejects(op(ro,'add_candidates',i),/FORBIDDEN/);
 const active=await grant();await db.query("update trip_members set status='suspended' where id=$1",[owner.member]);
 try{await assert.rejects(op(active,'add_candidates',i),/MEMBER_REQUIRED/);}finally{await db.query("update trip_members set status='active' where id=$1",[owner.member]);}
 assert.ok(applied.operationId);
});
test('two independent connections using one version produce exactly one conflict',async()=>{
 if(!process.env.DB_TEST_URL) return;
 const other=(await db.query("insert into ai_connect.clients(name,redirect_uris) values('合成第二連線',array['https://callback.example.test/oauth']) returning id")).rows[0].id;
 const a=await grant(),b=await grant('direct',undefined,owner,other);
 const rev=(await rpc('ai_unified_activity',{p_grant:a,p_trip:f.fixture.trip})).tripVersion;
 const connections=await Promise.all([db.openPeer(),db.openPeer()]);
 try{
  assert.notEqual((await connections[0].query('select pg_backend_pid() id')).rows[0].id,(await connections[1].query('select pg_backend_pid() id')).rows[0].id);
  const results=await Promise.allSettled(connections.map((c,n)=>{const i=input(f.fixture.trip);i.scope.expectedVersion=rev;return op(n?b:a,'add_candidates',i,owner,c);}));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1,JSON.stringify(results.map(r=>r.status==='rejected'?{message:r.reason.message,where:r.reason.where}:r.status)));assert.match(results.find(r=>r.status==='rejected').reason.message,/VERSION_CONFLICT/);
  console.log('# PG17_UNIFIED_TWO_BACKENDS_ONE_VERSION_CONFLICT');
 }finally{await Promise.all(connections.map(c=>c.close()));}
});
function store(){return new OAuthStore({async transaction(run){await db.exec('begin;set local role ai_connect_broker');try{const r=await run(db);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}});}
const refresh=(token,clientId=client)=>store().exchange(new URLSearchParams({grant_type:'refresh_token',client_id:clientId,resource:config.resource,refresh_token:token}),config);
async function token(g,days=1){const t=opaqueToken();await db.query("insert into ai_connect.tokens(hash,grant_id,kind,expires_at) values($1,$2,'refresh',now()+$3::int*interval '1 day')",[hashToken(t),g,days]);return t;}
test('migration preserves exact old scope/trips/expiry; refresh cannot extend old 30-day cap',async()=>{
 const row=(await db.query('select * from ai_connect.grants where id=$1',[oldGrant.id])).rows[0];
 assert.deepEqual(row.operations,['list_trips']);assert.deepEqual(row.trip_ids,[f.fixture.trip]);assert.equal(row.write_mode,'propose');assert.equal(+row.expires_at,+oldExpiry);
 const t=await token(oldGrant.id),r=await refresh(t,oldClient);
 assert.equal(r.scope,'list_trips');assert.equal(r.expires_in,300);
 const expiry=(await db.query('select expires_at from ai_connect.tokens where hash=$1',[hashToken(r.refresh_token)])).rows[0].expires_at;
 assert.equal(+expiry,+oldExpiry);assert.equal(+(await db.query('select expires_at from ai_connect.grants where id=$1',[oldGrant.id])).rows[0].expires_at,+oldExpiry);
});
test('refresh rotates to 90-day sliding idle, 5-minute access, reuse revokes family, idle expiry refuses',async()=>{
 const g=await grant(),first=await token(g),r=await refresh(first);
 const rows=(await db.query('select kind,extract(epoch from expires_at-now())::int seconds from ai_connect.tokens where hash=any($1)',[[hashToken(r.refresh_token),hashToken(r.access_token)]])).rows;
 assert.ok(rows.find(x=>x.kind==='refresh').seconds>=89*86400);assert.ok(rows.find(x=>x.kind==='access').seconds<=300);
 const next=await refresh(r.refresh_token);assert.notEqual(next.refresh_token,r.refresh_token);
 await assert.rejects(refresh(first),/invalid_grant/);
 await assert.rejects(refresh(next.refresh_token),/invalid_grant/);
 assert.ok((await db.query('select revoked_at from ai_connect.grants where id=$1',[g])).rows[0].revoked_at);
 const active=await grant(),expired=await token(active,-1);await assert.rejects(refresh(expired),/invalid_grant/);
 await db.query("update trip_members set status='suspended' where id=$1",[owner.member]);
 try{await assert.rejects(refresh(await token(active)),/invalid_grant/);}finally{await db.query("update trip_members set status='active' where id=$1",[owner.member]);}
});
test('newly accepted trip is live-visible and leaving stops access immediately',async()=>{
 const newcomer=f.fixture.actors[3],g=await grant('direct',undefined,newcomer);
 assert.equal((await rpc('ai_connect_effective_trips',{p_grant:g},newcomer)).includes(f.fixture.trip),false);
 await db.query("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'one_off')",[f.fixture.trip,newcomer.member]);
 assert.ok((await rpc('ai_connect_effective_trips',{p_grant:g},newcomer)).includes(f.fixture.trip));
 const r=await op(g,'add_candidates',input(f.fixture.trip),newcomer);assert.ok(r.operationId);
 await db.query('delete from trip_participants where trip_id=$1 and member_id=$2',[f.fixture.trip,newcomer.member]);
 assert.equal((await rpc('ai_connect_effective_trips',{p_grant:g},newcomer)).includes(f.fixture.trip),false);
 await assert.rejects(op(g,'add_candidates',input(f.fixture.trip),newcomer),/NOT_FOUND/);
});
test('disabled client and excluded trip stop new writes and replay',async()=>{
 const g=await grant(),i=input(f.fixture.trip);await op(g,'add_candidates',i);
 await db.query('update ai_connect.clients set enabled=false where id=$1',[client]);
 try{await assert.rejects(op(g,'add_candidates',i),/FORBIDDEN/);}finally{await db.query('update ai_connect.clients set enabled=true where id=$1',[client]);}
 await rpc('ai_connect_adjust',{p_grant:g,p_trips:[],p_excluded:[f.fixture.trip]});
 await assert.rejects(op(g,'add_candidates',i),/NOT_FOUND/);
});
test('direct inactive draft, itinerary add/update, stale CAS and undo preserve formal plan',async()=>{
 const g=await grant(),tid=f.fixture.trip;
 const candidate=await op(g,'add_candidates',input(tid));
 const active=(await db.query('select active_plan_id from trips where id=$1',[tid])).rows[0].active_plan_id;
 const d=await op(g,'create_plan_draft',{scope:{tripId:tid,requestId:randomUUID()},name:'合成直接草案',active:false,placements:[{candidateId:candidate.createdIds[0],day:1,start:'12:00',end:'13:00'}]});
 const appClient=f.client('organizer'),ctx={userId:owner.user,memberId:owner.member,repository:new SupabaseRepository(appClient),channel:'human',now:()=>new Date().toISOString()};
 const visible=await executeRead(ctx,new SupabaseReadPort(appClient),{operation:'list_drafts',tripId:tid});assert.equal(visible.ok,true);assert.ok(visible.data.items.some(p=>p.id===d.draftId));
 assert.ok(d.draftId);assert.equal((await db.query('select active_plan_id from trips where id=$1',[tid])).rows[0].active_plan_id,active);
 await undo(g,tid,d.operationId);
 const item={name:'合成一般行程',day:1,start:'14:00',end:'15:00'};
 const a=await op(g,'add_itinerary_item',{scope:{tripId:tid,requestId:randomUUID()},item});
 const u=await op(g,'update_itinerary_item',{scope:{tripId:tid,requestId:randomUUID()},itemId:a.id,expectedVersion:a.version,item:{...item,name:'合成修改'}});
 await assert.rejects(op(g,'update_itinerary_item',{scope:{tripId:tid,requestId:randomUUID()},itemId:a.id,expectedVersion:a.version,item}),/VERSION_CONFLICT/);
 await undo(g,tid,u.operationId);
 assert.equal((await db.query('select location from trip_itinerary where id=$1',[a.id])).rows[0].location,item.name);
});
const flight=()=>({flightNumber:'ZZ123',departure:{airport:'TPE',date:'2035-01-16',time:'09:00',timezone:'Asia/Taipei'},arrival:{airport:'CJU',date:'2035-01-16',time:'12:00',timezone:'Asia/Seoul'},status:'tentative'});
const lodging=()=>({name:'合成旅館',checkIn:'2035-01-16',checkOut:'2035-01-20',timezone:'Asia/Taipei',status:'tentative'});
test('direct flight/lodging adds and updates use App booking CAS, activity and undo',async()=>{
 const g=await grant(),tid=f.fixture.trip;
 for(const [kind,value,table] of [['flight',flight(),'flight_segments'],['lodging',lodging(),'lodging_stays']]){
  const add=await op(g,'add_'+kind,{scope:{tripId:tid,requestId:randomUUID()},[kind]:value});
  const id=add.createdIds[0];const prior=(await db.query(`select * from ${table} where id=$1`,[id])).rows[0];
  const update=await op(g,'update_'+kind,{scope:{tripId:tid,requestId:randomUUID()},itemId:id,expectedVersion:prior.version,[kind]:{...value,...(kind==='flight'?{flightNumber:'ZZ456'}:{name:'合成改名旅館'})}});
  await undo(g,tid,update.operationId);
  assert.equal((await db.query(`select * from ${table} where id=$1`,[id])).rows[0][kind==='flight'?'flight_no':'name'],kind==='flight'?'ZZ123':'合成旅館');
 }
});
test('assign/claim, booking status and planner reuse public mates history with client attribution and safe undo',async()=>{
 const g=await grant(),tid=f.fixture.trip;
 const shared=await rpc('app_mates_write',{p_trip:tid,p_id:null,p_version:0,p_request:randomUUID(),p_origin:'manual',p_value:{kind:'lodging',summary:{name:'合成共享住宿',check_in:'2035-01-16',check_out:'2035-01-20'},status:'pending',assignee:null},p_confirm:true});
 const a=await op(g,'claim_owner',{scope:{tripId:tid,requestId:randomUUID()},itemId:shared.id,expectedVersion:shared.version});assert.ok(a.history_id);
 await undo(g,tid,a.operationId);
 let snapshot=await rpc('app_mates_read',{p_trip:tid}),item=snapshot.items.find(i=>i.id===shared.id);
 const assigned=await op(g,'assign_owner',{scope:{tripId:tid,requestId:randomUUID()},itemId:item.id,expectedVersion:item.version,memberId:f.fixture.actors[1].member});
 snapshot=await rpc('app_mates_read',{p_trip:tid});item=snapshot.items.find(i=>i.id===shared.id);
 await op(g,'set_booking_status',{scope:{tripId:tid,requestId:randomUUID()},itemId:item.id,expectedVersion:item.version,status:'booked'});
 await assert.rejects(undo(g,tid,assigned.operationId),/UNDO_CONFLICT/);
 const planner=await op(g,'set_planner',{scope:{tripId:tid,requestId:randomUUID()},expectedVersion:snapshot.planner.version,memberId:owner.member});
 await undo(g,tid,planner.operationId);
 const activity=await rpc('ai_unified_activity',{p_grant:g,p_trip:tid});assert.ok(activity.items.some(a=>a.operation==='claim_owner' && a.collaboration));
});
test('tier3 expense remains pending even on a direct grant; deletes and admin are undiscoverable',async()=>{
 const g=await grant(),tid=f.fixture.trip;
 const p=await rpc('ai_create_proposal',{p_action:'prepare',p_grant:g,p_operation:'add_expense',p_input:{scope:{tripId:tid,requestId:randomUUID()},expense:{name:'合成費用',amount:100,currency:'JPY',date:'2035-01-17'}}});
 assert.equal(p.result,null);
 await assert.rejects(op(g,'add_expense',{scope:{tripId:tid,requestId:randomUUID()},expense:{}}),/INVALID_INPUT/);
 const ops=await rpc('ai_connect_proposals_supported',{});for(const name of ['delete_trip','publish_trip','remove_member'])assert.equal(ops.includes(name),false);
});
test('legacy trip without participants stays in effective grants and list_trips; collaboration uses the legacy access fallback',async()=>{
 const tid=randomUUID();await db.query("insert into trips(id,name,group_id,organizer_member_id,start_date,end_date,legacy_eligible,legacy_group_edit,visibility) values($1,'合成 legacy',$2,$3,'2035-01-16','2035-01-20',true,true,'private')",[tid,f.fixture.group,owner.member]);
 await db.query('delete from trip_participants where trip_id=$1',[tid]);
 const g=await grant();assert.ok((await rpc('ai_connect_effective_trips',{p_grant:g})).includes(tid));
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:owner.user,role:'authenticated'})]);await db.exec('set role authenticated');try{assert.ok((await db.query('select id from public.app_trip_summaries()')).rows.some(t=>t.id===tid));}finally{await db.exec('reset role');}
 assert.ok((await op(g,'set_planner',{scope:{tripId:tid,requestId:randomUUID()},expectedVersion:0,memberId:owner.member})).history_id);
});
test('later vote protects newly created candidate from cascade deletion during undo',async()=>{
 const g=await grant(),r=await op(g,'add_candidates',input(f.fixture.trip));
 await db.query('insert into candidate_votes(trip_id,candidate_id,member_id,preference) values($1,$2,$3,3)',[f.fixture.trip,r.createdIds[0],f.fixture.actors[1].member]);
 await assert.rejects(undo(g,f.fixture.trip,r.operationId),/UNDO_CONFLICT/);
 assert.equal((await db.query('select count(*)::int n from candidate_votes where candidate_id=$1',[r.createdIds[0]])).rows[0].n,1);
});
test('migration replay does not change grants or expose internal tables to broker/users',async()=>{
 await db.exec(await readFile(new URL('../../supabase/production/ai/07_unified_ai.sql',import.meta.url),'utf8'));
 await db.exec('set role ai_connect_broker');try{await assert.rejects(db.query('select * from ai_unified.operations'));await assert.rejects(db.query('select * from trip_bucket_list'));}finally{await db.exec('reset role');}
 await db.exec('set role authenticated');try{await assert.rejects(db.query('select * from ai_unified.changes'));}finally{await db.exec('reset role');}
 assert.equal((await db.query('select enabled from app_import.state')).rows[0].enabled,false);
});
test('source booking undo refuses after a later shared edit by another mate',async()=>{
 const g=await grant(),tid=f.fixture.trip;
 const added=await op(g,'add_flight',{scope:{tripId:tid,requestId:randomUUID()},flight:flight()});
 await rpc('app_mates_write',{p_trip:tid,p_id:null,p_version:0,p_request:randomUUID(),p_origin:'manual',p_value:{kind:'lodging',summary:{name:'合成旅伴住宿',check_in:'2035-01-16',check_out:'2035-01-20'},status:'pending',assignee:null},p_confirm:true},f.fixture.actors[1]);
 await assert.rejects(undo(g,tid,added.operationId),/UNDO_CONFLICT/);
});
test('shared lodging update can be performed by another mate, uses item CAS and undo',async()=>{
 const tid=f.fixture.trip,shared=await rpc('app_mates_write',{p_trip:tid,p_id:null,p_version:0,p_request:randomUUID(),p_origin:'manual',p_value:{kind:'lodging',summary:{name:'合成共同住宿',check_in:'2035-01-16',check_out:'2035-01-20'},status:'pending',assignee:null},p_confirm:true});
 const mate=f.fixture.actors[1],g=await grant('direct',undefined,mate);
 const u=await op(g,'update_lodging',{scope:{tripId:tid,requestId:randomUUID()},itemId:shared.id,expectedVersion:shared.version,lodging:lodging()},mate);
 assert.ok(u.history_id);
 await op(g,'undo_operation',{scope:{tripId:tid,requestId:randomUUID()},operationId:u.operationId},mate);
 const snapshot=await rpc('app_mates_read',{p_trip:tid},mate);assert.equal(snapshot.items.find(i=>i.id===shared.id).summary.name,'合成共同住宿');
});
test('new normal trip can be undone without deleting later work',async()=>{
 const g=await grant(),created=await op(g,'create_trip',{requestId:randomUUID(),name:'合成可撤銷旅程',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Taipei'});
 const ui={scope:{tripId:created.tripId,requestId:randomUUID()},operationId:created.operationId};
 const receipt=await op(g,'undo_operation',ui);assert.equal(receipt.tripRemoved,true);assert.deepEqual(await op(g,'undo_operation',ui),receipt);
 const activity=await rpc('ai_unified_activity',{p_grant:g,p_trip:created.tripId});assert.ok(activity.items.some(e=>e.operationId===receipt.operationId));
 assert.equal((await db.query('select count(*)::int n from trips where id=$1',[created.tripId])).rows[0].n,0);
});
test('propose mode holds a trip snapshot and refuses confirmation after another mate edit',async()=>{
 const g=await grant('propose'),p=await op(g,'add_candidates',input(f.fixture.trip));
 await rpc('app_mates_planner',{p_trip:f.fixture.trip,p_member:owner.member,p_version:(await rpc('app_mates_read',{p_trip:f.fixture.trip})).planner.version,p_request:randomUUID()});
 // A normal App candidate edit advances the trip revision even if it restores the text.
 await db.query("update trip_bucket_list set title=title where trip_id=$1",[f.fixture.trip]);
 await assert.rejects(rpc('ai_unified_operation',{p_action:'confirm',p_id:p.authorizationId}),/RECONFIRM_REQUIRED/);
});
test('booking additions and bundled create undo remove only their own source rows, wallets and timeline refs',async()=>{
 const g=await grant(),tid=f.fixture.trip;
 for(const [kind,value,table] of [['flight',flight(),'flight_segments'],['lodging',lodging(),'lodging_stays']]){
  const added=await op(g,'add_'+kind,{scope:{tripId:tid,requestId:randomUUID()},[kind]:value});
  await undo(g,tid,added.operationId);
  for(const rowId of added.createdIds){assert.equal((await db.query(`select count(*)::int n from ${table} where id=$1`,[rowId])).rows[0].n,0);assert.equal((await db.query('select count(*)::int n from wallet_items where id=$1',[rowId])).rows[0].n,0);assert.equal((await db.query('select count(*)::int n from travel_timeline_refs where ref_id=$1',[rowId])).rows[0].n,0);}
 }
 const created=await op(g,'create_trip',{requestId:randomUUID(),name:'合成航住旅程',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Taipei',flights:[flight()],lodgings:[lodging()]});
 const ui={scope:{tripId:created.tripId,requestId:randomUUID()},operationId:created.operationId};
 const receipt=await op(g,'undo_operation',ui);assert.equal(receipt.tripRemoved,true);assert.deepEqual(await op(g,'undo_operation',ui),receipt);
 const activity=await rpc('ai_unified_activity',{p_grant:g,p_trip:created.tripId});assert.ok(activity.items.some(e=>e.operationId===receipt.operationId));
 assert.equal((await db.query('select count(*)::int n from trips where id=$1',[created.tripId])).rows[0].n,0);
});
test('a summary-only group observer cannot read planning activity snapshots',async()=>{
 const observer=f.fixture.actors[2],g=await grant('read_only',['list_trips','list_activity'],observer);
 assert.ok((await rpc('ai_connect_effective_trips',{p_grant:g},observer)).includes(f.fixture.trip));
 await assert.rejects(rpc('ai_unified_activity',{p_grant:g,p_trip:f.fixture.trip},observer),/FORBIDDEN/);
});
test('direct create_trip with two flights and lodging returns exactly three public shared items',async()=>{
 const g=await grant('direct',['create_trip','add_flight','add_lodging','get_shared_summary','undo_operation']);
 const i={requestId:randomUUID(),name:'合成整合旅程',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Taipei',flights:[flight(),{...flight(),flightNumber:'ZZ124'}],lodgings:[{...lodging(),url:'https://www.booking.com/hotel/kr/synthetic.html'}]};
 const created=await op(g,'create_trip',i);assert.deepEqual(await op(g,'create_trip',i),created);
 const s=await rpc('app_mates_shared_summary',{p_trip:created.tripId,p_grant:g});
 assert.deepEqual(Object.keys(s).sort(),['items','participants','planner','tripId']);
 assert.equal(s.items.length,3);assert.equal(new Set(s.items.map(x=>x.source_id)).size,3);
 assert.equal(s.items.filter(x=>x.kind==='flight').length,2);assert.ok(s.items.every(x=>x.status==='pending' && x.assignee===null));
 for(const x of s.items){
  const allowed=x.kind==='flight'?['name','flight_no','dep_airport','arr_airport','dep_terminal','arr_terminal','dep_local','arr_local','dep_tz','arr_tz']:['name','address','check_in','check_out','map_url','website_url'];
  assert.ok(Object.keys(x.summary).every(k=>allowed.includes(k)));
 }
 assert.equal(s.items.find(x=>x.kind==='lodging').summary.website_url,'https://www.booking.com/hotel/kr/synthetic.html');
 await undo(g,created.tripId,created.operationId);
 assert.equal((await db.query('select count(*)::int n from app_mates.items where trip_id=$1',[created.tripId])).rows[0].n,0);
 assert.equal((await db.query('select count(*)::int n from app_mates.history where trip_id=$1',[created.tripId])).rows[0].n,0);
});
async function legacyTrip(){
 const tid=randomUUID();await db.query("insert into trips(id,name,group_id,organizer_member_id,start_date,end_date,legacy_eligible,legacy_group_edit,visibility) values($1,'合成整合 legacy',$2,$3,'2035-01-16','2035-01-20',true,true,'group_shared')",[tid,f.fixture.group,owner.member]);
 await db.query('delete from trip_participants where trip_id=$1',[tid]);return tid;
}
test('legacy direct assignment, claim, planner, status and unified summary use App access; stranger and limited spectator refused',async()=>{
 const tid=await legacyTrip(),mate=f.fixture.actors[1],g=await grant('direct',undefined,mate);
 const add=await op(await grant(),'add_lodging',{scope:{tripId:tid,requestId:randomUUID()},lodging:lodging()});
 const read=()=>rpc('app_mates_shared_summary',{p_trip:tid,p_grant:readGrant},mate);
 const readGrant=await grant('direct',['get_shared_summary'],mate);
 let s=await read(),item=s.items.find(x=>x.source_id===add.createdIds[0]);assert.ok(item);
 for(const [name,extra] of [['assign_owner',{memberId:owner.member}],['claim_owner',{}],['set_booking_status',{status:'booked'}]]){
  await op(g,name,{scope:{tripId:tid,requestId:randomUUID()},itemId:item.id,expectedVersion:item.version,...extra},mate);
  item=(await read()).items.find(x=>x.id===item.id);
 }
 assert.equal(item.assignee,mate.member);assert.equal(item.status,'booked');
 const planner=await op(g,'set_planner',{scope:{tripId:tid,requestId:randomUUID()},expectedVersion:s.planner.version,memberId:mate.member},mate);
 assert.equal((await read()).planner.member_id,mate.member);
 await op(g,'undo_operation',{scope:{tripId:tid,requestId:randomUUID()},operationId:planner.operationId},mate);
 assert.equal((await read()).planner.member_id,null);
 const strangers=[f.fixture.actors[3],f.fixture.actors[2]];
 await db.query("insert into group_members(group_id,member_id,role) values($1,$2,'member') on conflict do nothing",[f.fixture.group,strangers[1].member]);
 await db.query("update trips set visibility='limited' where id=$1",[tid]);
 for(const actor of strangers){
  const denied=await grant('direct',undefined,actor);
  for(const [name,extra] of [['assign_owner',{memberId:owner.member}],['claim_owner',{}],['set_booking_status',{status:'pending'}],['set_planner',{memberId:actor.member}]]){
   const args={scope:{tripId:tid,requestId:randomUUID()},expectedVersion:name==='set_planner'?1:item.version,...(name==='set_planner'?{}:{itemId:item.id}),...extra};
   await assert.rejects(op(denied,name,args,actor),/NOT_FOUND|MATES_FORBIDDEN/);
  }
  const rg=await grant('read_only',['get_shared_summary'],actor);
  await assert.rejects(rpc('app_mates_shared_summary',{p_trip:tid,p_grant:rg},actor),/MATES_FORBIDDEN/);
 }
 assert.equal((await db.query('select count(*)::int n from trip_participants where trip_id=$1',[tid])).rows[0].n,0);
});
test('direct source updates preserve linked identity, assignee and status; source and booking undo leave no orphan items',async()=>{
 const g=await grant(),tid=f.fixture.trip,mate=f.fixture.actors[1];
 for(const [kind,value,table] of [['flight',flight(),'flight_segments'],['lodging',lodging(),'lodging_stays']]){
  const a=await op(g,'add_'+kind,{scope:{tripId:tid,requestId:randomUUID()},[kind]:value});const id=a.createdIds[0];
  let item=(await rpc('app_mates_read',{p_trip:tid})).items.find(x=>x.source_id===id);
  await rpc('app_mates_write',{p_trip:tid,p_id:item.id,p_version:item.version,p_request:randomUUID(),p_origin:'manual',p_value:{kind,summary:item.summary,status:'booked',assignee:mate.member},p_confirm:true},mate);
  const prior=(await db.query(`select * from ${table} where id=$1`,[id])).rows[0];
  const u=await op(g,'update_'+kind,{scope:{tripId:tid,requestId:randomUUID()},itemId:id,expectedVersion:prior.version,[kind]:{...value,...(kind==='flight'?{flightNumber:'ZZ555'}:{name:'合成整合更新住宿'}),status:'tentative'}});
  let next=(await rpc('app_mates_read',{p_trip:tid})).items.find(x=>x.source_id===id);
  assert.equal(next.id,item.id);assert.equal(next.status,'booked');assert.equal(next.assignee,mate.member);assert.ok(next.version>item.version);
  await undo(g,tid,u.operationId);
  next=(await rpc('app_mates_read',{p_trip:tid})).items.find(x=>x.source_id===id);assert.equal(next.id,item.id);assert.equal(next.status,'booked');assert.equal(next.assignee,mate.member);
  // The earlier add is protected by the mate edit, even after source update undo.
  await assert.rejects(undo(g,tid,a.operationId),/UNDO_CONFLICT/);
  const b=await op(g,'add_'+kind,{scope:{tripId:tid,requestId:randomUUID()},[kind]:value});const bid=b.createdIds[0];
  await undo(g,tid,b.operationId);
  assert.equal((await db.query('select count(*)::int n from app_mates.items where source_id=$1',[bid])).rows[0].n,0);
  assert.equal((await db.query(`select count(*)::int n from ${table} where id=$1`,[bid])).rows[0].n,0);
 }
});
test('created-trip and source-update undo refuse a later edit to their linked item by another mate',async()=>{
 const g=await grant(),mate=f.fixture.actors[1];
 const c=await op(g,'create_trip',{requestId:randomUUID(),name:'合成撤銷保護',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Taipei',flights:[flight()],lodgings:[lodging()]});
 await rpc('app_add_trip_participant',{p_trip:c.tripId,p_member:mate.member});
 let item=(await rpc('app_mates_read',{p_trip:c.tripId})).items[0];
 const edit=async(tid,x)=>rpc('app_mates_write',{p_trip:tid,p_id:x.id,p_version:x.version,p_request:randomUUID(),p_origin:'manual',p_value:{kind:x.kind,summary:x.summary,status:'booked',assignee:mate.member},p_confirm:true},mate);
 await edit(c.tripId,item);await assert.rejects(undo(g,c.tripId,c.operationId),/UNDO_CONFLICT/);
 const a=await op(g,'add_flight',{scope:{tripId:f.fixture.trip,requestId:randomUUID()},flight:flight()});
 const sid=a.createdIds[0],version=(await db.query('select version from flight_segments where id=$1',[sid])).rows[0].version;
 const u=await op(g,'update_flight',{scope:{tripId:f.fixture.trip,requestId:randomUUID()},itemId:sid,expectedVersion:version,flight:{...flight(),flightNumber:'ZZ777'}});
 item=(await rpc('app_mates_read',{p_trip:f.fixture.trip})).items.find(x=>x.source_id===sid);
 await edit(f.fixture.trip,item);
 await assert.rejects(undo(g,f.fixture.trip,u.operationId),/UNDO_CONFLICT/);
 await assert.rejects(undo(g,f.fixture.trip,a.operationId),/UNDO_CONFLICT/);
 assert.equal((await db.query('select flight_no from flight_segments where id=$1',[sid])).rows[0].flight_no,'ZZ777');
});
test('v4 four-operation collaboration grant remains unchanged and can read/propose/confirm on legacy trips',async()=>{
 const tid=await legacyTrip(),ops=['list_trips','get_itinerary','get_shared_summary','propose_shared_update'];
 // Created before 07 in before(): preserve all old fields and finite expiry.
 const old=(await db.query('select * from ai_connect.grants where id=$1',[oldMates.id])).rows[0];
 assert.deepEqual(old.operations,ops);assert.equal(old.write_mode,'propose');assert.equal(old.grant_mode,'accessible');assert.equal(+old.expires_at,+oldMates.expires_at);
 const a=await op(await grant(),'add_lodging',{scope:{tripId:tid,requestId:randomUUID()},lodging:lodging()});
 const s=await rpc('app_mates_shared_summary',{p_trip:tid,p_grant:old.id});const item=s.items.find(x=>x.source_id===a.createdIds[0]);assert.ok(item);
 const p=await rpc('app_mates_propose',{p_trip:tid,p_id:item.id,p_version:item.version,p_request:randomUUID(),p_patch:{status:'booked'},p_grant:old.id});
 assert.equal((await rpc('app_mates_proposal',{p_trip:tid,p_id:p.id,p_action:'confirm'})).status,'applied');
 await assert.rejects(op(old.id,'set_booking_status',{scope:{tripId:tid,requestId:randomUUID()},itemId:item.id,expectedVersion:item.version,status:'pending'}),/FORBIDDEN/);
 const refreshed=await refresh(await token(old.id),oldClient);assert.equal(refreshed.scope,ops.join(' '));
 assert.deepEqual((await db.query('select operations from ai_connect.grants where id=$1',[old.id])).rows[0].operations,ops);
});
test('private details, wallet values, order/ticket codes and private URLs stay out of summary, history, activity and direct output',async()=>{
 const g=await grant('direct',['create_trip','add_lodging','get_shared_summary','update_lodging','claim_owner','list_activity','undo_operation']);
 const c=await op(g,'create_trip',{requestId:randomUUID(),name:'合成私密隔離',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Taipei',lodgings:[lodging()]});
 const tid=c.tripId,source=(await db.query('select id,version from lodging_stays where trip_id=$1',[tid])).rows[0];
 await db.query("update lodging_stays set name='order PRIVATE-ORDER',address='passport A12345678',notes='PRIVATE-NOTES',map_url='https://example.test/manage?token=PRIVATE-URL' where id=$1",[source.id]);
 await db.query("insert into booking_private_details(owner_member_id,ref_type,ref_id,booking_code,e_ticket_no,ticket_url) values($1,'lodging_stay',$2,'PRIVATE-ORDER','PRIVATE-TICKET','https://example.test/order?token=PRIVATE-URL')",[owner.member,source.id]);
 await db.query("update wallet_items set title='PRIVATE-WALLET',payment_status='paid',ticket_status='received' where trip_id=$1",[tid]);
 const version=(await db.query('select version from lodging_stays where id=$1',[source.id])).rows[0].version;
 const updated=await op(g,'update_lodging',{scope:{tripId:tid,requestId:randomUUID()},itemId:source.id,expectedVersion:version,lodging:lodging()});
 let s=await rpc('app_mates_shared_summary',{p_trip:tid,p_grant:g});
 const claimed=await op(g,'claim_owner',{scope:{tripId:tid,requestId:randomUUID()},itemId:s.items[0].id,expectedVersion:s.items[0].version});
 const activity=await rpc('ai_unified_activity',{p_grant:g,p_trip:tid}),history=await rpc('app_mates_read',{p_trip:tid});
 assert.doesNotMatch(JSON.stringify([c,updated,claimed,s,activity,history]),/PRIVATE-|booking_code|e_ticket_no|ticket_url|payment_status|ticket_status|booking_private_details|wallet_items|\/manage|\/order/);
 assert.equal((await db.query('select booking_code from booking_private_details where ref_id=$1',[source.id])).rows[0].booking_code,'PRIVATE-ORDER');
 assert.equal((await db.query('select title from wallet_items where trip_id=$1',[tid])).rows[0].title,'PRIVATE-WALLET');
});
test('two PG17 connections directly update the same linked source and shared item: exactly one conflict each',async()=>{
 assert.ok(db.openPeer,'real PG17 required');const tid=f.fixture.trip,g=await grant();
 const a=await op(g,'add_lodging',{scope:{tripId:tid,requestId:randomUUID()},lodging:lodging()});
 const source=a.createdIds[0],peers=await Promise.all([db.openPeer(),db.openPeer()]);
 try{
  assert.notEqual((await peers[0].query('select pg_backend_pid() id')).rows[0].id,(await peers[1].query('select pg_backend_pid() id')).rows[0].id);
  for(const name of ['update_lodging','set_booking_status']){
   const item=(await rpc('app_mates_read',{p_trip:tid})).items.find(x=>x.source_id===source);
   const version=name==='update_lodging'?(await db.query('select version from lodging_stays where id=$1',[source])).rows[0].version:item.version;
   const results=await Promise.allSettled(peers.map((peer,n)=>op(g,name,{scope:{tripId:tid,requestId:randomUUID()},itemId:name==='update_lodging'?source:item.id,expectedVersion:version,...(name==='update_lodging'?{lodging:{...lodging(),name:`合成競爭住宿 ${n}`}}:{status:n?'booked':'cancelled'})},owner,peer)));
   assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected' && /VERSION_CONFLICT|MATES_CONFLICT/.test(r.reason.message)).length,1);
  }
  console.log('# PG17_UNIFIED_LINKED_TWO_BACKENDS_ONE_VERSION_CONFLICT');
 }finally{await Promise.all(peers.map(p=>p.close()));}
});
test('existing-booking tidy remains preview plus one confirmation, idempotent beside unified ledger; rollback never deletes sources',async()=>{
 const tid=await legacyTrip(),g=await grant();
 // Reproduce bookings from before 08 without publishing them during reinstallation.
 await db.exec(await readFile(new URL('../../supabase/production/ai/08_shared_bookings.rollback.sql',import.meta.url),'utf8'));
 const ids=[];
 for(const [kind,value] of [['flight',{flight_no:'ZZ888',dep_local:'2035-01-16T09:00',arr_local:'2035-01-16T12:00',dep_tz:'Asia/Taipei',arr_tz:'Asia/Seoul'}],['stay',{name:'合成待整理住宿',check_in_local:'2035-01-16T15:00',check_out_local:'2035-01-20T11:00',tz:'Asia/Seoul'}]]){
  const b=await rpc('app_save_travel_booking',{p_kind:kind,p_id:null,p_version:null,p_input:{trip_id:tid,...value},p_members:[]});ids.push(b.id);
 }
 const sources=async()=> (await db.query("select (select jsonb_agg(to_jsonb(f) order by id) from flight_segments f where trip_id=$1) flights,(select jsonb_agg(to_jsonb(l) order by id) from lodging_stays l where trip_id=$1) stays",[tid])).rows[0];
 const before=await sources();
 await db.exec(await readFile(new URL('../../supabase/production/ai/08_shared_bookings.sql',import.meta.url),'utf8'));assert.deepEqual(await sources(),before);
 assert.equal((await rpc('app_mates_read',{p_trip:tid})).items.length,0);
 const preview=await rpc('app_mates_tidy_preview',{p_trip:tid});assert.equal(preview.length,2);
 assert.equal((await rpc('app_mates_read',{p_trip:tid})).items.length,0);
 const ledger=await op(g,'set_planner',{scope:{tripId:tid,requestId:randomUUID()},expectedVersion:0,memberId:owner.member});const request=randomUUID();
 const args={p_trip:tid,p_preview:JSON.stringify(preview),p_request:request},r=await rpc('app_mates_tidy',args);assert.equal(r.item_ids.length,2);
 assert.deepEqual(await rpc('app_mates_tidy',args),r);assert.deepEqual(await rpc('app_mates_tidy_preview',{p_trip:tid}),[]);
 await undo(g,tid,ledger.operationId);
 assert.deepEqual(await sources(),before);assert.equal((await rpc('app_mates_read',{p_trip:tid})).items.length,2);
 await db.exec(await readFile(new URL('../../supabase/production/ai/08_shared_bookings.rollback.sql',import.meta.url),'utf8'));assert.deepEqual(await sources(),before);
 await db.exec(await readFile(new URL('../../supabase/production/ai/08_shared_bookings.sql',import.meta.url),'utf8'));assert.deepEqual(await sources(),before);
 assert.equal((await rpc('app_mates_read',{p_trip:tid})).items.length,2);
});
// Keep this inventory tied to the live PG17 FK graph, including descendants of
// descendants. Each actual table gets a later no-op UPDATE, so snapshot equality
// alone cannot accidentally make its undo pass.
async function seedDependencies(tid){
 const ids={},rows=new Map();
 const add=async(table,value)=>{
  const keys=Object.keys(value),q=k=>'"'+k+'"';
  const result=(await db.query(`insert into ${table} (${keys.map(q)}) values (${keys.map((_,n)=>'$'+(n+1))}) returning to_jsonb(${table.split('.').at(-1)}.*) row`,keys.map(k=>value[k] && typeof value[k]==='object' && !Array.isArray(value[k])?JSON.stringify(value[k]):value[k]))).rows[0].row;
  rows.set(table,result);return result.id;
 };
 const m=f.fixture.actors[1].member;
 ids.plan=await add('public.trip_plans',{trip_id:tid,name:'合成相依草案'});
 ids.candidate=await add('public.trip_bucket_list',{trip_id:tid,category:'restaurant',title:'合成相依候選'});
 ids.item=await add('public.trip_itinerary',{trip_id:tid,plan_id:ids.plan,candidate_id:ids.candidate,day:1,location:'合成相依站',start_time:'10:00',end_time:'11:00'});
 ids.flight=await add('public.flight_segments',{trip_id:tid,flight_no:'ZZ001',dep_local:'2035-01-16T09:00',arr_local:'2035-01-16T12:00',dep_tz:'Asia/Taipei',arr_tz:'Asia/Seoul'});
 ids.stay=await add('public.lodging_stays',{trip_id:tid,name:'合成相依住宿',check_in_local:'2035-01-16T15:00',check_out_local:'2035-01-20T11:00',tz:'Asia/Seoul'});
 ids.wallet=await add('public.wallet_items',{trip_id:tid,category:'flight',title:'合成相依錢包',created_by:m});
 await add('public.flight_segment_passengers',{segment_id:ids.flight,member_id:m});
 await add('public.lodging_stay_members',{stay_id:ids.stay,member_id:m});
 await add('public.wallet_item_holders',{wallet_item_id:ids.wallet,member_id:m});
 await add('public.trip_member_ticket_status',{itinerary_id:ids.item,member_name:'合成成員'});
 await add('public.activity_participation',{trip_id:tid,itinerary_id:ids.item,member_id:m});
 await add('public.actual_visits',{trip_id:tid,itinerary_id:ids.item,member_id:m,source_key:'synthetic',visit_date:'2035-01-16',place_key:'synthetic',location:'合成造訪'});
 await add('public.booking_private_details',{owner_member_id:m,ref_type:'flight_segment',ref_id:ids.flight,booking_code:'PRIVATE-DEPENDENCY'});
 await add('public.booking_payment_events',{id:randomUUID(),trip_id:tid,ref_type:'flight_segment',ref_id:ids.flight,created_by:m,phase:'deposit',amount_minor:1,currency:'TWD',total_minor:1,payer_member_id:m,participant_ids:[m]});
 ids.list=await add('public.candidate_lists',{trip_id:tid,name:'合成清單'});
 await add('public.candidate_list_items',{trip_id:tid,list_id:ids.list,candidate_id:ids.candidate});
 await add('public.candidate_votes',{trip_id:tid,candidate_id:ids.candidate,member_id:m,preference:3});
 await add('public.candidate_private_notes',{trip_id:tid,candidate_id:ids.candidate,member_id:m,note:'PRIVATE-DEPENDENCY'});
 await add('public.trip_plan_snapshots',{trip_id:tid,plan_id:ids.plan,version:1,items:[]});
 await add('public.trip_accommodations',{trip_id:tid,day:1,name:'合成舊住宿'});
 await add('public.transport_segments',{trip_id:tid,mode:'walk'});
 await add('public.trip_category_budgets',{trip_id:tid,category:'food',currency:'TWD',amount_minor:1});
 await add('public.trip_expenses',{trip_id:tid,item_name:'合成支出',amount:1,payer:'合成成員',participants:[]});
 await add('public.trip_fx_rates',{trip_id:tid,currency:'KRW',rate_to_base:1,recorded_by:m});
 await add('public.trip_journals',{trip_id:tid,day:1,content:'合成日記'});
 await add('public.trip_memos',{trip_id:tid,content:'合成備忘'});
 await add('public.trip_photos',{trip_id:tid,day:1,url:'https://example.test/synthetic.jpg'});
 await add('public.trip_lifecycle_events',{trip_id:tid,actor_member_id:m,from_state:'planning',to_state:'ongoing',reason:'合成事件',version:1});
 await add('public.trip_participants',{trip_id:tid,member_id:m,kind:'group_member'});
 await add('public.legacy_trip_access',{trip_id:tid,member_id:m});
 ids.invitation=await add('public.invitations',{trip_id:tid,token_hash:Buffer.from(randomUUID()).toString('hex'),target_type:'trip',group_id:f.fixture.group,created_by:m});
 await add('public.invitation_receipts',{invitation_id:ids.invitation,user_id:f.fixture.actors[1].user,member_id:m});
 await add('public.invite_applications',{invitation_id:ids.invitation,applicant_user_id:f.fixture.actors[1].user});
 await add('app_mates.invites',{id:ids.invitation,trip_id:tid});
 await add('app_mates.planners',{trip_id:tid,member_id:m});
 ids.shared=(await db.query('select id from app_mates.items where source_id=$1',[ids.flight])).rows[0].id;
 await add('app_mates.proposals',{trip_id:tid,actor:m,user_id:f.fixture.actors[1].user,request_id:randomUUID(),item_id:ids.shared,expected_version:1,input:{},before_data:{},value:{}});
 await add('app_mates.tidy_receipts',{trip_id:tid,actor:m,request_id:randomUUID(),preview:[],result:{}});
 await add('app_preferences.trip_values',{trip_id:tid,member_id:m});
 await add('app_destinations.settings',{trip_id:tid});
 await add('app_destinations.segments',{trip_id:tid,position:1,country:'合成國',city:'合成市',start_date:'2035-01-16',end_date:'2035-01-20',language:'zh-TW',currency:'TWD',timezone:'Asia/Taipei',lat:0,lng:0});
 await add('app_phase1.owner_maintenance',{owner_id:owner.user,trip_id:tid,reason:'合成測試',expires_at:'2035-01-20T00:00Z'});
 ids.batch=await add('app_import.batches',{actor:m,trip:tid,request_id:randomUUID(),content:{},receipt:{}});
 await add('app_import.changes',{batch:ids.batch,ref:'synthetic',kind:'candidate',target:ids.candidate,written_row:{}});
 await add('app_import.previews',{actor:m,trip:tid,hash:'synthetic',body:{}});
 ids.legacyBatch=await add('public.import_batches',{actor:owner.user,target:tid,request_id:randomUUID(),content:{}});
 await add('public.import_batch_items',{batch_id:ids.legacyBatch,client_ref:'synthetic',target_id:ids.candidate,written_row:{}});
 await add('public.import_sources',{trip_id:tid,batch_id:ids.batch,client_ref:'synthetic',target_id:ids.candidate,author:owner.user,source:{visibility:'trip'}});
 await add('ai_ops_p4b2.confirmations',{actor:owner.user,member:m,trip:tid,operation:'add_candidates',request_id:randomUUID(),content:{},body:{}});
 await add('ai_ops_p4b3.confirmations',{actor:owner.user,member:m,trip:tid,request_id:randomUUID(),content:{},identity:{},preview:{}});
 await add('public.travel_timeline_refs',{trip_id:tid,ref_type:'flight_segment',ref_id:ids.flight});
 await add('app_mates.history',{trip_id:tid,entity_id:ids.shared,entity_kind:'item',actor:m,request_id:randomUUID(),origin:'manual',request:{},after_data:{}});
 // Automatic source publication creates shared items.
 for(const table of ['public.trips','public.travel_timeline_refs','app_mates.items','app_mates.history']){
  rows.set(table,(await db.query(`select to_jsonb(t) row from ${table} t where ${table==='public.trips'?'id':'trip_id'}=$1 limit 1`,[tid])).rows[0].row);
 }
 return rows;
}
test('every FK dependency and polymorphic booking-private dependency advances revision and refuses undo after a later edit',async t=>{
 const g=await grant(),created=await op(g,'create_trip',{requestId:randomUUID(),name:'合成完整相依圖',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Taipei'}),tid=created.tripId;
 const rows=await seedDependencies(tid);
 const graph=(await db.query(`with recursive deps(rel) as (select 'public.trips'::regclass::oid union select c.conrelid from pg_constraint c join deps d on c.confrelid=d.rel where c.contype='f') select n.nspname||'.'||c.relname name from deps join pg_class c on c.oid=rel join pg_namespace n on n.oid=c.relnamespace order by 1`)).rows.map(r=>r.name);
 assert.deepEqual([...rows.keys()].filter(k=>k!=='public.booking_private_details').sort(),graph);
 for(const [table,row] of rows)await t.test(table,async()=>{
  const r=await op(g,'add_candidates',input(tid));
  const column=Object.keys(row)[0];
  const keys=(await db.query(`select a.attname from pg_constraint c cross join unnest(c.conkey) k join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k where c.conrelid=$1::regclass and c.contype='p'`,[table])).rows.map(r=>r.attname);
  const selector=Object.fromEntries(keys.map(k=>[k,row[k]]));
  const before=(await db.query(`select to_jsonb(t) row from ${table} t where to_jsonb(t) @> $1::jsonb limit 1`,[JSON.stringify(selector)])).rows[0].row;
  const revision=(await db.query('select revision from ai_unified.revisions where trip_id=$1',[tid])).rows[0].revision;
  // Same-value update stands for a later write (including another member's private data).
  await db.query(`update ${table} set "${column}"="${column}" where to_jsonb(${table.split('.').at(-1)}) @> $1::jsonb`,[JSON.stringify(selector)]);
  assert.ok(Number((await db.query('select revision from ai_unified.revisions where trip_id=$1',[tid])).rows[0].revision)>Number(revision),table);
  await assert.rejects(undo(g,tid,r.operationId),/UNDO_CONFLICT/);
  assert.equal((await db.query('select count(*)::int n from trip_bucket_list where id=$1',[r.createdIds[0]])).rows[0].n,1);
  // Versioned source triggers can advance metadata, but the row must survive.
  assert.ok((await db.query(`select count(*)::int n from ${table} t where to_jsonb(t)->$1=$2::jsonb`,[column,JSON.stringify(before[column])])).rows[0].n>0);
 });
});

async function operationConnection(g,actor=owner){
 const record=(await db.query('select * from ai_connect.grants where id=$1',[g])).rows[0];
 const appClient=f.client(actor===owner?'organizer':'member');
 return {grant:{...record,trip_ids:await rpc('ai_connect_effective_trips',{p_grant:g},actor)},context:{userId:actor.user,memberId:actor.member,repository:new SupabaseRepository(appClient),channel:'human',now:()=>new Date().toISOString()},port:{},client:{async rpc(name,args){try{return {data:await rpc(name,args,actor),error:null};}catch(error){return {data:null,error};}}},async recheck(){}};
}
test('pre-07 v4 activity grant keeps only own undoable import batches; fresh consent sees unified ledger without private fields',async()=>{
 const tid=f.fixture.trip,g=await grant(),other=f.fixture.actors[1];
 const unified=await op(g,'add_candidates',input(tid,'合成共同活動'));
 const candidate=unified.createdIds[0];
 const makeBatch=async actor=>{
  const id=randomUUID(),receipt={batchId:id,actorId:actor.member,target:{type:'trip',id:tid},requestId:randomUUID(),createdIds:[candidate],updatedIds:[]};
  await db.query('insert into app_import.batches(id,actor,trip,request_id,content,receipt) values($1,$2,$3,$4,$5,$6)',[id,actor.user,tid,receipt.requestId,'{}',JSON.stringify(receipt)]);
  await db.query("insert into app_import.changes(batch,ref,kind,target,written_row) select $1,'synthetic','candidate',id,to_jsonb(c) from trip_bucket_list c where id=$2",[id,candidate]);return id;
 };
 const own=await makeBatch(owner),theirs=await makeBatch(other);
 await db.query("update trip_bucket_list set note='PRIVATE-ACTIVITY',link='https://example.test/manage?token=PRIVATE-ACTIVITY' where id=$1",[candidate]);
 await db.exec('update app_import.state set enabled=true');
 try{
  const old=await operationConnection(oldActivity.id);
  assert.equal(old.grant.write_mode,'propose');assert.equal(old.grant.unified_activity,false);
  const legacy=await runOperation(old,'list_activity',{tripId:tid,onlyOwnUndoableImportBatches:true},config.issuer);
  assert.deepEqual(legacy.data.items.map(x=>x.batchId),[own]);assert.ok(!legacy.data.items.some(x=>x.batchId===theirs));
  assert.deepEqual(Object.keys(legacy.data.items[0]).sort(),['batchId','receiptId','requestId','undoableCount','protectedCount'].sort());
  await assert.rejects(runOperation(old,'list_activity',{tripId:tid},config.issuer),/INVALID_INPUT/);
  await assert.rejects(rpc('ai_unified_activity',{p_grant:oldActivity.id,p_trip:tid}),/NOT_FOUND/);
  const fresh=await runOperation(await operationConnection(g),'list_activity',{tripId:tid},config.issuer);
  assert.ok(fresh.data.items.some(x=>x.operationId===unified.operationId));
  assert.doesNotMatch(JSON.stringify([legacy,fresh]),/PRIVATE-ACTIVITY|booking_code|payment_status|ticket_status/);
 }finally{await db.exec('update app_import.state set enabled=false');}
});
test('only the new consent signature marks expanded activity access',async()=>{
 const code=opaqueToken(),id=await rpc('ai_connect_authorize',{p_client:oldClient,p_trips:[f.fixture.trip],p_operations:['list_activity'],p_resource:config.resource,p_hash:hashToken(code),p_redirect:config.redirects[0],p_challenge:challenge,p_mode:'trips',p_excluded:[]});
 assert.equal((await db.query('select unified_activity from ai_connect.grants where id=$1',[id])).rows[0].unified_activity,false);
 assert.equal((await db.query('select unified_activity from ai_connect.grants where id=$1',[await grant()])).rows[0].unified_activity,true);
});
test('PG17 registered client generation controls omitted scope on both preview and consent; umbrella expands enabled operations',async()=>{
 const oldEnv={...process.env};Object.assign(process.env,{AI_CONNECT_ENABLED:'true',AI_CONNECT_WRITES_ENABLED:'true',AI_CONNECT_ORIGIN:config.issuer,AI_CONNECT_ALLOWED_REDIRECT_URIS:config.redirects[0]});
 try{
  const registered=await store().register({client_name:'合成新註冊',redirect_uris:config.redirects},config);
  const appClient=f.client('organizer');let consentCalls=0;
  const clientAdapter={...appClient,rpc(name,args){if(name==='ai_connect_proposals_supported')return Promise.resolve({data:[...tier2Operations,'add_expense','propose_shared_update'],error:null});if(name==='ai_connect_authorize'){consentCalls++;return Promise.resolve({data:randomUUID(),error:null});}return appClient.rpc(name,args);}};
  const deps={store:store(),authenticate:async()=>({userId:owner.user,memberId:owner.member,client:clientAdapter})};
  for(const [clientId,modern] of [[oldClient,false],[registered.client_id,true]]){
   assert.equal((await store().client(clientId,config.redirects[0])).unified_scope_default,modern);
   for(const scope of [undefined,'','   ','trip_record']){
    const q=new URLSearchParams({client_id:clientId,redirect_uri:config.redirects[0],response_type:'code',code_challenge:challenge,code_challenge_method:'S256',resource:config.resource});if(scope!==undefined)q.set('scope',scope);
    const allowed=modern || scope==='trip_record';
    const preview=await consentPreview(new Request(config.issuer+'/api/ai/connect/consent?'+q),deps);
    assert.equal(preview.status,allowed?200:400);const body=await preview.json();
    if(allowed)assert.deepEqual(body.operations,enabledOperations([...tier2Operations,'add_expense','propose_shared_update'],true));else assert.equal(body.error,'invalid_scope');
    const before=consentCalls;
    const result=await oauthEndpoint(new Request(config.issuer+'/api/ai/connect/consent',{method:'POST',headers:{origin:config.issuer,'content-type':'application/json'},body:JSON.stringify({query:q.toString()})}),'consent',deps);
    assert.equal(result.status,allowed?200:400);assert.equal(consentCalls,before+(allowed?1:0));
   }
  }
 }finally{for(const k of Object.keys(process.env))if(!(k in oldEnv))delete process.env[k];Object.assign(process.env,oldEnv);}
});
test('activity omits planning snapshots after the caller loses the App planning gate',async()=>{
 const tid=f.fixture.trip,g=await grant(),c=await op(g,'add_candidates',input(tid,'PRIVATE-HIDDEN-CANDIDATE'));
 const draft=await op(g,'create_plan_draft',{scope:{tripId:tid,requestId:randomUUID()},name:'PRIVATE-HIDDEN-DRAFT',active:false,placements:[{candidateId:c.createdIds[0],day:1,start:'09:00',end:'10:00'}]});
 await db.query("update trips set legacy_eligible=true where id=$1",[tid]);
 try{
  const activity=await rpc('ai_unified_activity',{p_grant:g,p_trip:tid});
  assert.ok(activity.items.some(x=>x.operationId===draft.operationId));
  assert.doesNotMatch(JSON.stringify(activity),/PRIVATE-HIDDEN/);
 }finally{await db.query('update trips set legacy_eligible=false where id=$1',[tid]);}
});
test('later participation, trip preferences, shared history and timeline edits survive refused undo',async()=>{
 const g=await grant(),mate=f.fixture.actors[1];
 const added=await op(g,'add_itinerary_item',{scope:{tripId:f.fixture.trip,requestId:randomUUID()},item:{name:'合成參與站',day:1,start:'15:00',end:'16:00'}});
 await rpc('app_set_activity_participation',{p_trip:f.fixture.trip,p_item:added.id,p_skipped:true,p_group:'合成同行'},mate);
 await assert.rejects(undo(g,f.fixture.trip,added.operationId),/UNDO_CONFLICT/);
 assert.equal((await db.query('select skipped from activity_participation where itinerary_id=$1',[added.id])).rows[0].skipped,true);
 for(const dependency of ['preferences','history','timeline']){
  const c=await op(g,'create_trip',{requestId:randomUUID(),name:'合成相依撤銷',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Taipei',flights:[flight()]});
  if(dependency==='preferences')await db.query('insert into app_preferences.trip_values(trip_id,member_id) values($1,$2)',[c.tripId,owner.member]);
  if(dependency==='history')await db.query("insert into app_mates.history(trip_id,entity_id,entity_kind,actor,request_id,origin,request,after_data) select $1,id,'item',$2,$3,'manual','{}','{}' from app_mates.items where trip_id=$1 limit 1",[c.tripId,mate.member,randomUUID()]);
  if(dependency==='timeline')await db.query('update travel_timeline_refs set ref_id=ref_id where trip_id=$1',[c.tripId]);
  await assert.rejects(undo(g,c.tripId,c.operationId),/UNDO_CONFLICT/);
  assert.equal((await db.query('select count(*)::int n from trips where id=$1',[c.tripId])).rows[0].n,1);
  const table={preferences:'app_preferences.trip_values',history:'app_mates.history',timeline:'public.travel_timeline_refs'}[dependency];
  assert.ok((await db.query(`select count(*)::int n from ${table} where trip_id=$1`,[c.tripId])).rows[0].n>0);
 }
});

test('rollback preserves finite old grants and restores baseline routines without leaving writer privileges',async()=>{
 const before=(await db.query('select signature,definition from ai_unified.baseline order by signature')).rows;
 // Explicit disposal of only this suite's synthetic new-grant fixtures.
 await db.exec('truncate ai_unified.operations cascade;delete from ai_create.proposals;delete from app_mates.proposals;delete from ai_connect.proposals;delete from ai_connect.tokens;delete from ai_connect.codes');
 await db.query('delete from ai_connect.grants where id<>$1',[oldGrant.id]);
 await db.exec(await readFile(new URL('../../supabase/production/ai/08_shared_bookings.rollback.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../../supabase/production/ai/07_unified_ai.rollback.sql',import.meta.url),'utf8'));
 for(const r of before)assert.equal((await db.query('select pg_get_functiondef($1::regprocedure) definition',[r.signature])).rows[0].definition,r.definition);
 assert.equal((await db.query("select count(*)::int n from pg_roles where rolname='ai_unified_writer'")).rows[0].n,0);
 const old=(await db.query('select operations,expires_at from ai_connect.grants where id=$1',[oldGrant.id])).rows[0];assert.deepEqual(old.operations,['list_trips']);assert.equal(+old.expires_at,+oldExpiry);
});
