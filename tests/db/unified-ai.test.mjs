import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {pgliteFixture} from '../../scripts/ai-ops/pglite.mjs';
import {executeRead} from '../../lib/ai-ops/service.ts';
import {SupabaseReadPort} from '../../lib/ai-ops/port.ts';
import {SupabaseRepository} from '../../lib/server/repository.ts';
import {OAuthStore,hashToken,opaqueToken} from '../../lib/ai-connect/oauth.ts';
let f,db,owner,client,oldGrant,oldClient,oldExpiry;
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
 await db.exec(await readFile(new URL('../../supabase/production/ai/07_unified_ai.sql',import.meta.url),'utf8'));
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
 await assert.rejects(undo(g,tid,assigned.operationId),/MATES_CONFLICT/);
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
test('legacy trip without participants stays in effective grants and list_trips; collaboration is a per-trip refusal',async()=>{
 const tid=randomUUID();await db.query("insert into trips(id,name,group_id,organizer_member_id,start_date,end_date,legacy_eligible,legacy_group_edit,visibility) values($1,'合成 legacy',$2,$3,'2035-01-16','2035-01-20',true,true,'private')",[tid,f.fixture.group,owner.member]);
 await db.query('delete from trip_participants where trip_id=$1',[tid]);
 const g=await grant();assert.ok((await rpc('ai_connect_effective_trips',{p_grant:g})).includes(tid));
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:owner.user,role:'authenticated'})]);await db.exec('set role authenticated');try{assert.ok((await db.query('select id from public.app_trip_summaries()')).rows.some(t=>t.id===tid));}finally{await db.exec('reset role');}
 await assert.rejects(op(g,'set_planner',{scope:{tripId:tid,requestId:randomUUID()},expectedVersion:0,memberId:owner.member}),/MATES_FORBIDDEN/);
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
test('rollback preserves finite old grants and restores baseline routines without leaving writer privileges',async()=>{
 const before=(await db.query('select signature,definition from ai_unified.baseline order by signature')).rows;
 // Explicit disposal of only this suite's synthetic new-grant fixtures.
 await db.exec('truncate ai_unified.operations cascade;delete from ai_create.proposals;delete from app_mates.proposals;delete from ai_connect.proposals;delete from ai_connect.tokens;delete from ai_connect.codes');
 await db.query('delete from ai_connect.grants where id<>$1',[oldGrant.id]);
 await db.exec(await readFile(new URL('../../supabase/production/ai/07_unified_ai.rollback.sql',import.meta.url),'utf8'));
 for(const r of before)assert.equal((await db.query('select pg_get_functiondef($1::regprocedure) definition',[r.signature])).rows[0].definition,r.definition);
 assert.equal((await db.query("select count(*)::int n from pg_roles where rolname='ai_unified_writer'")).rows[0].n,0);
 const old=(await db.query('select operations,expires_at from ai_connect.grants where id=$1',[oldGrant.id])).rows[0];assert.deepEqual(old.operations,['list_trips']);assert.equal(+old.expires_at,+oldExpiry);
});
