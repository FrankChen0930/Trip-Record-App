import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {OAuthStore,opaqueToken,hashToken} from '../../lib/ai-connect/oauth.ts';
import {productionFixture,id} from './production-fixture.mjs';
import {applySteps,loadSteps} from '../../scripts/prod/upgrade.mjs';
import {pgliteClient} from '../../scripts/ai-ops/pglite.mjs';
import {importTestClient} from '../../scripts/ai-ops/write-fixture.mjs';
import {internalSession} from '../../scripts/ai-ops/write-session.ts';
import {SupabaseReadPort} from '../../lib/ai-ops/port.ts';
import {executeRead} from '../../lib/ai-ops/service.ts';
import {createRequestContext} from '../../lib/server/context.ts';
import {requireMember} from '../../lib/serverAuth.ts';
let db,client,service,context;
const trip=id(40),actor={user:id(2),member:id(21)},token='offline-'+actor.user;
async function caller(fn) {
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role:'authenticated'})]);
 await db.exec('set role authenticated');
 try{return await fn();}finally{await db.exec('reset role');}
}
before(async()=>{
 db=await productionFixture();
 await db.query("insert into public.trip_bucket_list(id,trip_id,title,category) values($1,$2,'合成既有候選','attraction')",[id(96),trip]);
 await applySteps(db,await loadSteps(),id(1),()=>{});
 // Fixture impersonation only: the PG17 migration login is not a superuser.
 // Production broker logins retain only their ai_connect_broker membership.
 await db.exec('grant ai_connect_broker to current_user with inherit false,set true');
 await db.exec('update app_import.state set enabled=true');
 // Synthetic old trip is made writable for the test; no participant is created.
 await db.query("update public.trips set manual_lifecycle='planning',start_date='2035-01-16',end_date='2035-01-20' where id=$1",[trip]);
 await db.query("insert into public.trip_bucket_list(trip_id,title,category) values($1,'合成隱藏分類','restaurant')",[trip]);
 await db.query("insert into public.trip_plans(trip_id,name) values($1,'合成隱藏草案')",[trip]);
 client=importTestClient(db,pgliteClient(db,actor),actor);
 service=await internalSession(client,token);
 const request=new Request('https://app.example.test',{headers:{authorization:'Bearer '+token}});
 const auth=await requireMember(request,()=>client);
 context=await createRequestContext(request,{authenticate:async()=>auth,channel:'human'});
});
after(async()=>db?.close());
test('legacy AI reads existing candidates and official itinerary without creating participants',async()=>{
 const port=new SupabaseReadPort(client);
 for(const input of [{operation:'list_candidates',tripId:trip},{operation:'get_itinerary',tripId:trip,day:1}]) {
  const r=await executeRead(context,port,input);assert.equal(r.ok,true,JSON.stringify(r));
  if(input.operation==='list_candidates') assert.deepEqual(r.data.items.map(row=>row.id),[id(96)]);
  else assert.deepEqual([...r.data.timed,...r.data.timeTbd].map(row=>row.id),[id(50)]);
 }
 assert.equal((await db.query('select count(*)::int n from public.trip_participants where trip_id=$1',[trip])).rows[0].n,0);
});
test('legacy candidate prepare -> App confirm -> execute -> exact replay -> protected undo',async()=>{
 const content={operation:'add_candidates',scope:{tripId:trip,requestId:'synthetic-legacy-candidate',expectedVersion:await service.version(trip)},candidates:[{clientRef:'legacy-stop',name:'合成舊旅程候選',category:'attraction'}],selectedRefs:['legacy-stop']};
 const preview=await service.prepare(content);
 await assert.rejects(service.execute({...content,authorizationId:preview.authorizationId}),/CONFIRMATION_REQUIRED/);
 await service.confirm(trip,preview.authorizationId);
 const applied=await service.execute({...content,authorizationId:preview.authorizationId});
 const replay=await service.execute({...content,authorizationId:preview.authorizationId});assert.equal(replay.data.replayed,true);
 assert.deepEqual(replay.fullReceipt,applied.fullReceipt);
 const candidate=applied.fullReceipt.createdIds[0];
 await caller(()=>db.query("update public.trip_bucket_list set note='合成本人修改' where id=$1",[candidate]));
 const batch=applied.fullReceipt.batchId;
 const undo={operation:'undo_action',scope:{tripId:trip,requestId:'synthetic-legacy-undo',expectedVersion:await service.version(trip)},batchId:batch,receiptId:batch};
 const prepared=await service.prepare(undo);await service.confirm(trip,prepared.authorizationId);
 await service.execute({...undo,authorizationId:prepared.authorizationId});
 assert.equal((await db.query('select note from public.trip_bucket_list where id=$1',[candidate])).rows[0].note,'合成本人修改');
});
test('legacy confirmed undo deletes only an unchanged candidate from its own receipt',async()=>{
 const content={operation:'add_candidates',scope:{tripId:trip,requestId:'synthetic-legacy-clean',expectedVersion:await service.version(trip)},candidates:[{clientRef:'clean-stop',name:'合成可撤銷候選',category:'lodging'}],selectedRefs:['clean-stop']};
 const preview=await service.prepare(content);await service.confirm(trip,preview.authorizationId);
 const applied=await service.execute({...content,authorizationId:preview.authorizationId});
 const candidate=applied.fullReceipt.createdIds[0],batch=applied.fullReceipt.batchId;
 assert.equal((await db.query('select category from public.trip_bucket_list where id=$1',[candidate])).rows[0].category,'accommodation');
 const undo={operation:'undo_action',scope:{tripId:trip,requestId:'synthetic-legacy-clean-undo',expectedVersion:await service.version(trip)},batchId:batch,receiptId:batch};
 const prepared=await service.prepare(undo);await service.confirm(trip,prepared.authorizationId);
 await service.execute({...undo,authorizationId:prepared.authorizationId});
 assert.equal((await db.query('select count(*)::int n from public.trip_bucket_list where id=$1',[candidate])).rows[0].n,0);
 assert.equal((await db.query('select count(*)::int n from public.trip_bucket_list where id=$1',[id(96)])).rows[0].n,1);
});
test('legacy external grant binds App confirmation and refuses replay after revocation',async()=>{
 const clientId=randomUUID();
 await db.query("insert into ai_connect.clients(id,name,redirect_uris) values($1,'合成連線',array['https://callback.example.test/oauth'])",[clientId]);
 const code=opaqueToken(),verifier=opaqueToken(),challenge=createHash('sha256').update(verifier).digest('base64url');
 const grant=(await caller(()=>db.query("select public.ai_connect_authorize($1,array[$2]::uuid[],array['add_candidates'],'https://app.example.test/api/mcp',$3,'https://callback.example.test/oauth',$4) id",[clientId,trip,hashToken(code),challenge]))).rows[0].id;
 const store=new OAuthStore({async transaction(run){
  await db.exec('begin');
  try {await db.exec('set local role ai_connect_broker');const result=await run(db);await db.exec('commit');return result;}catch(e){await db.exec('rollback');throw e;}
 }});
 await store.exchange(new URLSearchParams({grant_type:'authorization_code',client_id:clientId,resource:'https://app.example.test/api/mcp',redirect_uri:'https://callback.example.test/oauth',code,code_verifier:verifier}),{issuer:'https://app.example.test',resource:'https://app.example.test/api/mcp',redirects:['https://callback.example.test/oauth']});
 const content={operation:'add_candidates',scope:{tripId:trip,requestId:'synthetic-legacy-granted',expectedVersion:await service.version(trip)},candidates:[{clientRef:'granted-stop',name:'合成連線候選',category:'attraction'}],selectedRefs:['granted-stop']};
 const preview=await service.prepare(content);
 await caller(()=>db.query("select public.ai_connect_proposal('create',$1,$2,$3,'add_candidates',$4::jsonb,$5::jsonb)",[preview.authorizationId,grant,trip,JSON.stringify(content),JSON.stringify(preview)]));
 await service.confirm(trip,preview.authorizationId);
 const applied=await service.execute({...content,authorizationId:preview.authorizationId});
 assert.equal(applied.fullReceipt.createdIds.length,1);
 await caller(()=>db.query('select public.ai_connect_revoke($1)',[grant]));
 await assert.rejects(service.confirm(trip,preview.authorizationId),/PROPOSAL_REFUSED/);
 await assert.rejects(service.execute({...content,authorizationId:preview.authorizationId}),/PROPOSAL_REFUSED/);
 assert.equal((await db.query('select count(*)::int n from public.trip_bucket_list where id=$1',[applied.fullReceipt.createdIds[0]])).rows[0].n,1);
});
test('legacy grants never open drafts, new categories or raw memo/plan/itinerary writes',async()=>{
 const access=await caller(()=>db.query('select public.app_import_access($1) a',[trip]));
 assert.deepEqual(access.rows[0].a.supportedKinds,['candidate','place']);
 assert.deepEqual(access.rows[0].a.scopes[0].planIds,[]);
 const snapshot=await caller(()=>db.query('select public.app_import_read($1) a',[trip]));
 assert.ok(snapshot.rows[0].a.places.every(p=>p.name!=='合成隱藏分類'));
 assert.equal((await client.from('trip_plans').select('id').eq('trip_id',trip)).data.length,0);
 await assert.rejects(service.prepare({operation:'create_plan_draft',scope:{tripId:trip,requestId:'synthetic-legacy-draft',expectedVersion:await service.version(trip)},name:'合成拒絕',active:false,placements:[{candidateId:id(90),day:1,start:'10:00',end:'11:00'}]}),/LEGACY_DRAFT_UNAVAILABLE/);
 // Exercise restricted writer RLS directly, independent of TypeScript validation.
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role:'authenticated'})]);
 await db.exec('set role app_import_adapter');
 try {
  for(const sql of [
   "insert into public.trip_bucket_list(trip_id,title,category) values($1,'合成拒絕','restaurant')",
   "insert into public.trip_memos(trip_id,title) values($1,'合成拒絕')",
   "insert into public.trip_plans(trip_id,name) values($1,'合成拒絕')",
   "insert into public.trip_itinerary(trip_id,day,location,item_type) values($1,1,'合成拒絕','activity')"
  ]) await assert.rejects(db.query(sql,[trip]),/row-level security/);
 }finally{await db.exec('reset role');}
});
test('legacy rechecks membership, frozen snapshot, visibility, lifecycle and kill switches on every call',async()=>{
 const cases=[
  ["update trip_members set status='suspended' where id=$1","update trip_members set status='active' where id=$1",actor.member],
  ["update trips set visibility='private' where id=$1","update trips set visibility='group_shared' where id=$1",trip],
  ["update trips set legacy_group_edit=false where id=$1","update trips set legacy_group_edit=true where id=$1",trip],
  ["update trips set manual_lifecycle='completed' where id=$1","update trips set manual_lifecycle='planning' where id=$1",trip],
  ['update app_import.state set enabled=false','update app_import.state set enabled=true'],
  ['update app_phase1.state set active=false','update app_phase1.state set active=true'],
  ['delete from group_members where member_id=$1','insert into group_members(group_id,member_id) values(\''+id(10)+'\',$1)',actor.member],
  ['delete from legacy_trip_access where member_id=$1 and trip_id=\''+trip+'\'','insert into legacy_trip_access(trip_id,member_id) values(\''+trip+'\',$1)',actor.member]
 ];
 for(const [change,restore,arg] of cases) {
  await db.query(change,arg?[arg]:[]);
  try {await assert.rejects(caller(()=>db.query('select public.app_import_access($1)',[trip])),/IMPORT_FORBIDDEN/);}
  finally{await db.query(restore,arg?[arg]:[]);}
 }
 // Late group member has summary access, never frozen AI write authority.
 await db.query("insert into auth.users(id) values($1)",[id(3)]);
 await db.query("update trip_members set user_id=$1,status='active' where id=$2",[id(3),id(22)]);
 await db.query('insert into group_members(group_id,member_id) values($1,$2)',[id(10),id(22)]);
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id(3),role:'authenticated'})]);
 await db.exec('set role authenticated');
 try{await assert.rejects(db.query('select public.app_import_access($1)',[trip]),/IMPORT_FORBIDDEN/);}
 finally{await db.exec('reset role');}
});
