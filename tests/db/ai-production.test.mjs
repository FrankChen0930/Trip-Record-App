import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {pgliteFixture} from '../../scripts/ai-ops/pglite.mjs';
import {importTestClient} from '../../scripts/ai-ops/write-fixture.mjs';
import {internalSession} from '../../scripts/ai-ops/write-session.ts';
import {OAuthStore,hashToken,opaqueToken,oauthConfig} from '../../lib/ai-connect/oauth.ts';
import {connectionResolver} from '../../lib/ai-connect/runtime.ts';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {mcpHandler} from '../../lib/ai-connect/mcp.ts';
import {oauthEndpoint,consentPreview} from '../../lib/ai-connect/http.ts';
import {requireMember} from '../../lib/serverAuth.ts';
import {runOperation} from '../../lib/ai-connect/operations.ts';
let f,db,store,client,owner,config,registered,migrationRole;
const files=['01_ai_connect','02_ai_confirmations','03_ai_drafts','04_ai_create','05_ai_expense',...(process.env.DB_TEST_TRAVEL_MATES==='1'?['06_travel_mates']:[])];
const source=n=>readFile(new URL(`../../supabase/production/ai/${n}.sql`,import.meta.url),'utf8');
const quoteRole=role=>'"'+role.replaceAll('"','""')+'"';
// Preserve the first SQL error before a failed transaction can hide it behind 25P02.
async function checkedStep(label,run) {
 try {return await run();} catch(error) {
  await db.exec('rollback').catch(()=>{});
  await db.exec('reset role').catch(()=>{});
  throw new Error(`${label}: ${error.message}${error.code?' ['+error.code+']':''}${error.where?' | '+error.where.split('\n')[0]:''}`,{cause:error});
 }
}
async function migration(name) {
 return checkedStep(`migration ${name} as ${migrationRole}`,async()=>{
  await db.exec(`set role ${quoteRole(migrationRole)}`);
  assert.equal((await db.query('select rolsuper from pg_roles where rolname=current_user')).rows[0].rolsuper,false);
  await db.exec(await source(name));
  await db.exec('reset role');
 });
}
async function freshDraftTrip() {
 const trip=randomUUID(),candidate=randomUUID();
 await db.query(`insert into public.trips(id,name,group_id,organizer_member_id,visibility,start_date,end_date,start_timezone,end_timezone,manual_lifecycle)
  values($1,'合成鎖定旅程',$2,$3,'private','2035-01-16','2035-01-20','Asia/Seoul','Asia/Seoul','planning')`,[trip,f.fixture.group,owner.member]);
 await db.query("insert into public.trip_participants(trip_id,member_id,kind) values($1,$2,'group_member') on conflict do nothing",[trip,owner.member]);
 await db.query('insert into app_destinations.settings(trip_id,day_zero) values($1,true)',[trip]);
 await db.query("insert into public.trip_bucket_list(id,trip_id,title,category) values($1,$2,'合成候選','attraction')",[candidate,trip]);
 return {trip,candidate};
}
async function asRole(role,fn,actor=owner) {
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role})]);await db.exec(`set role ${role}`);
 try{return await fn();}finally{await db.exec('reset role');}
}
function rpcClient(actor) {
 const base=importTestClient(db,f.client(actor===owner?'organizer':'member'),actor);
 return {...base,rpc(name,args={}) {
  if(!name.startsWith('ai_connect_') && !name.startsWith('app_mates_')) return base.rpc(name,args);
  return asRole('authenticated',async()=>{try {
   const result=await db.query(`select public.${name}(${Object.keys(args).map((k,i)=>`${k}=>$${i+1}`).join(',')}) value`,Object.values(args).map(v=>v && typeof v==='object' && !Array.isArray(v)?JSON.stringify(v):v));
   return {data:result.rows[0].value,error:null};
  }catch(error){return {data:null,error};}},actor);
 }};
}
async function businessSnapshot() {
 return (await db.query(`select jsonb_build_object(
  'trips',(select jsonb_agg(t order by id) from public.trips t),
  'candidates',(select jsonb_agg(t order by id) from public.trip_bucket_list t),
  'plans',(select jsonb_agg(t order by id) from public.trip_plans t),
  'itinerary',(select jsonb_agg(t order by id) from public.trip_itinerary t),
  'batches',(select jsonb_agg(t order by id) from app_import.batches t),
  'changes',(select jsonb_agg(t order by to_jsonb(t)::text) from app_import.changes t)) snapshot`)).rows[0].snapshot;
}
async function functionSnapshot(signature) {
 return (await db.query(`select pg_get_functiondef(p.oid) definition,pg_get_userbyid(p.proowner) owner,
  (select jsonb_agg(to_jsonb(a) order by grantor,grantee,privilege_type,is_grantable)
   from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a) acl
  from pg_proc p where p.oid=$1::regprocedure`,[signature])).rows[0];
}
async function authorize(ops=['list_trips'],trip=f.fixture.trip) {
 const code=opaqueToken(),verifier=opaqueToken(),challenge=createHash('sha256').update(verifier).digest('base64url');
 const r=await client.rpc('ai_connect_authorize',{p_client:registered.client_id,p_trips:[trip],p_operations:ops,p_resource:config.resource,p_hash:hashToken(code),p_redirect:'https://callback.example.test/oauth',p_challenge:challenge});
 assert.equal(r.error,null);return {code,verifier,grant:r.data};
}
const exchange=(a,more={})=>store.exchange(new URLSearchParams({grant_type:'authorization_code',client_id:registered.client_id,resource:config.resource,redirect_uri:'https://callback.example.test/oauth',code:a.code,code_verifier:a.verifier,...more}),config);
const refresh=(token)=>store.exchange(new URLSearchParams({grant_type:'refresh_token',client_id:registered.client_id,resource:config.resource,refresh_token:token}),config);
before(async()=>{
 f=await pgliteFixture({disposableReal:true,mates:false});db=f.db;owner=f.fixture.actors[0];
 migrationRole=(await db.query('select current_user name')).rows[0].name;
 if(!process.env.DB_TEST_URL) {
  // PGlite connects as superuser. Exercise AI migrations as a non-superuser owner,
  // inheriting fixture ownership but unable to SET ROLE to the bootstrap superuser.
  await db.exec(`create role synthetic_migration_owner nosuperuser nobypassrls createrole inherit;
   grant ${quoteRole(migrationRole)} to synthetic_migration_owner with inherit true,set false;
   grant app_import_adapter to synthetic_migration_owner with admin true,inherit false,set false;`);
  migrationRole='synthetic_migration_owner';
 }
 for(const name of files) {await migration(name);await migration(name);}
 // Test harness impersonation only; production broker privileges stay unchanged.
 await db.exec('grant ai_connect_broker to current_user with inherit false,set true');
 await db.exec('update app_import.state set enabled=true');
 client=rpcClient(owner);
 config=oauthConfig({AI_CONNECT_ENABLED:'true',AI_CONNECT_ORIGIN:'https://app.example.test',AI_CONNECT_ALLOWED_REDIRECT_URIS:'https://callback.example.test/oauth'});
 store=new OAuthStore({transaction:run=>asRole('ai_connect_broker',async()=>{await db.exec('begin');try {const r=await run(db);await db.exec('commit');return r;} catch(e){await db.exec('rollback');throw e;}})});
 registered=await store.register({client_name:'合成 AI',redirect_uris:['https://callback.example.test/oauth']},config);
});
after(async()=>db?.close());
test('production SQL: restricted owners, broker cannot read App or mint grants; cross-account RLS',async()=>{
 const rows=(await db.query("select p.proname,r.rolname,r.rolsuper,r.rolbypassrls from pg_proc p join pg_roles r on r.oid=p.proowner where proname like 'ai_ops_p4b%' ")).rows;
 assert.equal(rows.length,4);assert.ok(rows.every(r=>r.rolname==='ai_ops_p4b3_writer' && !r.rolsuper && !r.rolbypassrls));
 await asRole('ai_connect_broker',async()=>{await assert.rejects(db.query('select * from public.trips'));await assert.rejects(db.query("insert into ai_connect.grants(client_id,user_id,member_id,trip_ids,operations,resource) values($1,$2,$3,array[$4]::uuid[],array['list_trips'],'x')",[registered.client_id,owner.user,owner.member,f.fixture.trip]));});
 const a=await authorize();
 await asRole('authenticated',async()=>{assert.equal((await db.query('select * from ai_connect.grants')).rows.length,0);assert.equal((await db.query('select * from ai_connect.codes')).rows.length,0);},f.fixture.actors[1]);
 const other=rpcClient(f.fixture.actors[1]);assert.equal((await other.rpc('ai_connect_revoke',{p_grant:a.grant})).data,false);
 const denied=await other.rpc('ai_connect_authorize',{p_client:registered.client_id,p_trips:[f.fixture.hiddenTrip??'44000000-0000-4000-8000-999999999999'],p_operations:['list_trips'],p_resource:config.resource,p_hash:hashToken(opaqueToken()),p_redirect:'https://callback.example.test/oauth',p_challenge:opaqueToken()});assert.ok(denied.error);
});
test('proposal reader uses only the caller UID wrapper without auth schema access',async()=>{
 const role='ai_connect_proposal_reader';
 assert.equal((await db.query("select has_schema_privilege($1,'auth','USAGE') allowed",[role])).rows[0].allowed,false);
 assert.equal((await db.query("select has_schema_privilege($1,'app_import','USAGE') and has_function_privilege($1,'app_import.uid()','EXECUTE') allowed",[role])).rows[0].allowed,true);
 const helper=(await db.query("select prosecdef,proconfig from pg_proc where oid='app_import.uid()'::regprocedure")).rows[0];
 assert.equal(helper.prosecdef,true);assert.ok(helper.proconfig.includes('search_path=""'));
 await asRole(role,async()=>{
  assert.equal((await db.query('select app_import.uid() id')).rows[0].id,owner.user);
  await assert.rejects(db.query('select id from auth.users'));
 });
 const guard=(await db.query("select pg_get_functiondef('public.ai_connect_assert_proposal(uuid,uuid)'::regprocedure) body")).rows[0].body;
 assert.doesNotMatch(guard,/auth\./);assert.match(guard,/app_import\.uid\(\)/);
 const policies=(await db.query("select qual from pg_policies where schemaname='ai_connect' and policyname in ('proposal_guard','grant_guard','grant_guard_lock')")).rows;
 assert.equal(policies.length,3);
 for(const p of policies) {assert.doesNotMatch(p.qual,/auth\./);assert.match(p.qual,/app_import\.uid\(\)/);}
});
test('OAuth code: PKCE, redirect, client, audience, expiry and single use',async()=>{
 const a=await authorize();
 for(const extra of [{code_verifier:opaqueToken()},{redirect_uri:'https://wrong.example.test'},{client_id:'44000000-0000-4000-8000-000000000999'},{resource:'https://other.example.test/api/mcp'}]) await assert.rejects(exchange(a,extra));
 const tokens=await exchange(a);assert.equal(tokens.expires_in,300);assert.equal(tokens.access_token.length,43);
 assert.equal((await db.query('select count(*)::int n from ai_connect.tokens where hash=$1',[hashToken(tokens.access_token)])).rows[0].n,1);
 await assert.rejects(exchange(a));
 assert.ok((await db.query('select revoked_at from ai_connect.grants where id=$1',[a.grant])).rows[0].revoked_at);
 const expired=await authorize();await db.query("update ai_connect.codes set expires_at=now()-interval '1 second' where hash=$1",[hashToken(expired.code)]);await assert.rejects(exchange(expired));
});
test('refresh rotation and replay revoke family; expiry and client disabled refuse',async()=>{
 const a=await authorize(),one=await exchange(a),two=await refresh(one.refresh_token);
 assert.notEqual(one.refresh_token,two.refresh_token);
 await assert.rejects(refresh(one.refresh_token));await assert.rejects(refresh(two.refresh_token));
 const b=await authorize(),t=await exchange(b);await db.query("update ai_connect.tokens set expires_at=now()-interval '1 second' where hash=$1",[hashToken(t.refresh_token)]);await assert.rejects(refresh(t.refresh_token));
 const c=await authorize(),u=await exchange(c);await db.query('update ai_connect.clients set enabled=false where id=$1',[registered.client_id]);await assert.rejects(refresh(u.refresh_token));await db.query('update ai_connect.clients set enabled=true where id=$1',[registered.client_id]);
});
test('shared operations: real RLS reads, proposal only, App confirm four-stop draft, replay, revoke',async()=>{
 process.env.AI_CONNECT_WRITES_ENABLED='true';
 const a=await authorize(['list_trips','list_drafts','create_plan_draft']),tokens=await exchange(a);
 const lookup={async lookup(hash) {return asRole('ai_connect_broker',async()=>(await db.query("select g.id,g.user_id,g.member_id,g.trip_ids,g.operations,g.version from ai_connect.tokens t join ai_connect.grants g on g.id=t.grant_id join ai_connect.clients c on c.id=g.client_id where t.hash=$1 and t.kind='access' and not t.used and t.expires_at>now() and g.expires_at>now() and g.revoked_at is null and c.enabled",[hash])).rows[0]??null);}};
 const resolver=connectionResolver(lookup,{async issue(){return 'offline-'+owner.user;}},()=>client);
 const c=await resolver.resolve(tokens.access_token);
 const list=await runOperation(c,'list_trips',{},config.issuer);assert.deepEqual(list.data.items.map(t=>t.id),[f.fixture.trip]);
 await assert.rejects(runOperation(c,'list_candidates',{tripId:f.fixture.trip},config.issuer));
 await assert.rejects(runOperation(c,'list_drafts',{tripId:f.fixture.secondTrip},config.issuer));
 const candidate=(await db.query('select id from trip_bucket_list where trip_id=$1 and deleted_at is null order by id limit 1',[f.fixture.trip])).rows[0].id;
 const input={scope:{tripId:f.fixture.trip,requestId:'synthetic-rainy-four'},name:'合成雨天四站',active:false,placements:[['10:00','11:00'],['12:00','13:00'],['14:00','15:00'],['16:00','17:00']].map(([start,end])=>({candidateId:candidate,day:3,start,end}))};
 const before=(await db.query('select count(*)::int n from trip_plans')).rows[0].n;
 const p=await runOperation(c,'create_plan_draft',input,config.issuer);assert.equal(p.data.status,'pending');assert.equal((await db.query('select count(*)::int n from trip_plans')).rows[0].n,before);
 await assert.rejects(runOperation(c,'create_plan_draft',{...input,confirmed:true},config.issuer));
 const saved=await client.rpc('ai_connect_proposal',{p_action:'read',p_id:p.data.authorizationId});assert.equal(saved.error,null);
 const service=await internalSession(client,'offline-'+owner.user);
 await assert.rejects(service.execute({...saved.data.content,authorizationId:p.data.authorizationId}),/CONFIRMATION_REQUIRED/);
 await service.confirm(f.fixture.trip,p.data.authorizationId);
 const applied=await service.execute({...saved.data.content,authorizationId:p.data.authorizationId});assert.equal(applied.data.receipt.createdIds.length,5);
 assert.equal((await service.execute({...saved.data.content,authorizationId:p.data.authorizationId})).data.replayed,true);
 const drafts=await runOperation(c,'list_drafts',{tripId:f.fixture.trip},config.issuer);assert.ok(drafts.data.items.some(t=>t.name==='合成雨天四站'));
 await store.revoke(new URLSearchParams({client_id:registered.client_id,token:tokens.access_token}));await assert.rejects(c.recheck());assert.ok((await client.rpc('ai_connect_proposal',{p_action:'read',p_id:p.data.authorizationId})).error);
 await assert.rejects(service.execute({...saved.data.content,authorizationId:p.data.authorizationId}),/PROPOSAL_REFUSED/);
 delete process.env.AI_CONNECT_WRITES_ENABLED;
});
test('HTTP OAuth consent with test issuer and official MCP SDK client use the deployment handlers',async()=>{
 const previous={AI_CONNECT_ENABLED:process.env.AI_CONNECT_ENABLED,AI_CONNECT_ORIGIN:process.env.AI_CONNECT_ORIGIN,AI_CONNECT_ALLOWED_REDIRECT_URIS:process.env.AI_CONNECT_ALLOWED_REDIRECT_URIS};
 Object.assign(process.env,{AI_CONNECT_ENABLED:'true',AI_CONNECT_ORIGIN:config.issuer,AI_CONNECT_ALLOWED_REDIRECT_URIS:config.redirects.join(',')});
 const deps={store,authenticate:req=>requireMember(req,()=>client)};
 const appHeaders={authorization:'Bearer offline-'+owner.user,origin:config.issuer,'content-type':'application/json'};
 const verifier=opaqueToken();
 const query=new URLSearchParams({client_id:registered.client_id,redirect_uri:config.redirects[0],response_type:'code',code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',state:'synthetic-state',scope:'list_trips list_drafts',resource:config.resource});
 let sdk;
 try {
  const preview=await consentPreview(new Request(config.issuer+'/api/ai/connect/consent?'+query,{headers:appHeaders}),deps);assert.equal(preview.status,200);assert.ok((await preview.json()).trips.some(t=>t.id===f.fixture.trip));
  const consent=await oauthEndpoint(new Request(config.issuer+'/api/ai/connect/consent',{method:'POST',headers:appHeaders,body:JSON.stringify({query:query.toString(),tripIds:[f.fixture.trip],grantMode:'trips',operations:['list_trips','list_drafts']})}),'consent',deps);
  assert.equal(consent.status,200);const redirect=new URL((await consent.json()).redirect);assert.equal(redirect.searchParams.get('state'),'synthetic-state');assert.equal(redirect.searchParams.get('iss'),config.issuer);
  const tokenResponse=await oauthEndpoint(new Request(config.issuer+'/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:registered.client_id,resource:config.resource,redirect_uri:config.redirects[0],grant_type:'authorization_code',code:redirect.searchParams.get('code'),code_verifier:verifier})}),'token',deps);
  assert.equal(tokenResponse.status,200);const token=await tokenResponse.json();
  const lookup={async lookup(hash){return asRole('ai_connect_broker',async()=>(await db.query("select g.id,g.user_id,g.member_id,g.trip_ids,g.operations,g.version from ai_connect.tokens t join ai_connect.grants g on g.id=t.grant_id join ai_connect.clients c on c.id=g.client_id where t.hash=$1 and t.kind='access' and not t.used and t.expires_at>now() and g.expires_at>now() and g.revoked_at is null and c.enabled and g.resource=$2",[hash,config.resource])).rows[0]??null);}};
  const resolver=connectionResolver(lookup,{async issue(){return 'offline-'+owner.user;}},()=>client),handler=mcpHandler(resolver);
  sdk=new Client({name:'synthetic-sdk-client',version:'1.0.0'});
  await sdk.connect(new StreamableHTTPClientTransport(new URL(config.resource),{requestInit:{headers:{Authorization:'Bearer '+token.access_token}},fetch:async(url,init)=>handler(new Request(url,init))}));
  const tools=await sdk.listTools();assert.deepEqual(tools.tools.map(t=>t.name),['list_trips','list_drafts']);
  const result=JSON.parse((await sdk.callTool({name:'list_trips',arguments:{}})).content[0].text);assert.equal(result.ok,true);assert.deepEqual(result.data.items.map(t=>t.id),[f.fixture.trip]);
  const deny=JSON.parse((await sdk.callTool({name:'list_drafts',arguments:{tripId:f.fixture.secondTrip}})).content[0].text);assert.equal(deny.ok,false);
  await store.revoke(new URLSearchParams({client_id:registered.client_id,token:token.access_token}));
  const refused=await handler(new Request(config.resource,{method:'POST',headers:{authorization:'Bearer '+token.access_token}}));assert.equal(refused.status,401);assert.ok(refused.headers.get('www-authenticate').includes('resource_metadata'));
 } finally {await sdk?.close();for(const [k,v] of Object.entries(previous)) if(v===undefined) delete process.env[k];else process.env[k]=v;}
});
test('fresh draft trip can prepare after the shared trip reaches its plan cap',async()=>{
 const service=await internalSession(client,'offline-'+owner.user);
 assert.equal((await db.query('select count(*)::int n from public.trip_plans where trip_id=$1',[f.fixture.trip])).rows[0].n,3);
 const original={operation:'create_plan_draft',scope:{tripId:f.fixture.trip,requestId:'synthetic-capped-trip',expectedVersion:await service.version(f.fixture.trip)},name:'合成上限',active:false,placements:[{candidateId:f.fixture.candidates[0],day:3,start:'10:00',end:'11:00'}]};
 await assert.rejects(service.prepare(original),/PLAN_LIMIT/);
 const {trip,candidate}=await freshDraftTrip();
 const a=await authorize(['create_plan_draft'],trip);await exchange(a);
 const content={...original,scope:{tripId:trip,requestId:'synthetic-fresh-trip',expectedVersion:await service.version(trip)},placements:[{candidateId:candidate,day:3,start:'10:00',end:'11:00'}]};
 const preview=await service.prepare(content);
 assert.equal((await client.rpc('ai_connect_proposal',{p_action:'create',p_id:preview.authorizationId,p_grant:a.grant,p_trip:trip,p_operation:'create_plan_draft',p_content:content,p_preview:preview})).error,null);
 await service.confirm(trip,preview.authorizationId);
 assert.equal((await db.query('select count(*)::int n from public.trip_plans where trip_id=$1',[trip])).rows[0].n,0);
});
test('PG17 two backends serialize grant revocation and client disable against draft execution',{skip:!process.env.DB_TEST_URL},async(t)=>{
 // Only the disposable PG17 runner supplies openPeer and passes the loopback guard.
 assert.equal(typeof db.openPeer,'function');
 const {trip,candidate}=await freshDraftTrip();
 const a=await authorize(['create_plan_draft'],trip),service=await internalSession(client,'offline-'+owner.user);await exchange(a);
 const content={operation:'create_plan_draft',scope:{tripId:trip,requestId:'synthetic-lock-order',expectedVersion:await service.version(trip)},name:'合成鎖定草案',active:false,placements:[{candidateId:candidate,day:3,start:'10:00',end:'11:00'}]};
 const preview=await service.prepare(content);
 assert.equal((await client.rpc('ai_connect_proposal',{p_action:'create',p_id:preview.authorizationId,p_grant:a.grant,p_trip:trip,p_operation:'create_plan_draft',p_content:content,p_preview:preview})).error,null);
 await service.confirm(trip,preview.authorizationId);
 const one=await db.openPeer(),two=await db.openPeer();
 const waitBlocked=async pid=>{
  const deadline=Date.now()+3000;
  while(Date.now()<deadline) {if((await db.query("select wait_event_type='Lock' as blocked from pg_stat_activity where pid=$1",[pid])).rows[0]?.blocked) return;await new Promise(r=>setTimeout(r,25));}
  assert.fail('second backend did not block on shared grant/client lock');
 };
 const begin=async()=>{await one.exec('begin');await one.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:owner.user,role:'authenticated'})]);await one.exec("set local role authenticated;set local statement_timeout='8s'");};
 try {
  await begin();
  const applied=(await one.query("select public.ai_ops_p4b3_draft($1,'execute',$2,$3::jsonb) result",[trip,preview.authorizationId,JSON.stringify(content)])).rows[0].result;
  assert.ok(applied.result.draftId);
  const pid=(await two.query('select pg_backend_pid() pid')).rows[0].pid;
  const revoking=two.query('update ai_connect.grants set revoked_at=now() where id=$1',[a.grant]);
  await waitBlocked(pid);await one.exec('commit');await revoking;
  await assert.rejects(service.execute({...content,authorizationId:preview.authorizationId}),/PROPOSAL_REFUSED/);
  await db.query('update ai_connect.grants set revoked_at=null where id=$1',[a.grant]);
  await begin();await one.query("select public.ai_ops_p4b3_draft($1,'execute',$2,$3::jsonb)",[trip,preview.authorizationId,JSON.stringify(content)]);
  const disabling=two.query('update ai_connect.clients set enabled=false where id=$1',[registered.client_id]);
  await waitBlocked(pid);await one.exec('commit');await disabling;
  await assert.rejects(service.execute({...content,authorizationId:preview.authorizationId}),/PROPOSAL_REFUSED/);
  t.diagnostic('PG17_AI_GRANT_AND_CLIENT_LOCK_ORDER_PROVEN');
 } finally {await one.exec('rollback');await one.close();await two.close();await db.query('update ai_connect.clients set enabled=true where id=$1',[registered.client_id]);}
});
test('PG17 revoke or disable first blocks then refuses confirm and execute without changing rows',{skip:!process.env.DB_TEST_URL},async(t)=>checkedStep('revoke/disable first',async()=>{
 assert.equal(typeof db.openPeer,'function');
 const one=await db.openPeer(),two=await db.openPeer(),service=await internalSession(client,'offline-'+owner.user);
 const {trip,candidate}=await freshDraftTrip();
 const pid=(await two.query('select pg_backend_pid() pid')).rows[0].pid;
 try {
  for(const kind of ['revoke','disable']) for(const action of ['confirm','execute']) {
   const a=await authorize(['create_plan_draft'],trip);await exchange(a);
   const content={operation:'create_plan_draft',scope:{tripId:trip,requestId:`synthetic-first-${kind}-${action}`,expectedVersion:await service.version(trip)},name:'合成先撤權',active:false,placements:[{candidateId:candidate,day:3,start:'10:00',end:'11:00'}]};
   const preview=await service.prepare(content);
   assert.equal((await client.rpc('ai_connect_proposal',{p_action:'create',p_id:preview.authorizationId,p_grant:a.grant,p_trip:trip,p_operation:'create_plan_draft',p_content:content,p_preview:preview})).error,null);
   if(action==='execute') await service.confirm(trip,preview.authorizationId);
   const before=await businessSnapshot(),confirmations=(await db.query('select * from ai_ops_p4b3.confirmations order by id')).rows;
   await one.exec('begin');
   if(kind==='revoke') await one.query('update ai_connect.grants set revoked_at=now() where id=$1',[a.grant]);
   else await one.query('update ai_connect.clients set enabled=false where id=$1',[registered.client_id]);
   await two.exec('begin');
   await two.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:owner.user,role:'authenticated'})]);
   await two.exec("set local role authenticated;set local statement_timeout='8s'");
   const refused=assert.rejects(two.query('select public.ai_ops_p4b3_draft($1,$2,$3,$4::jsonb)',[trip,action,preview.authorizationId,JSON.stringify(content)]),/PROPOSAL_REFUSED/);
   let blocked=false;
   for(let n=0;n<120;n++) {
    if((await db.query('select $1::int=any(pg_blocking_pids($2)) blocked',[(await one.query('select pg_backend_pid() pid')).rows[0].pid,pid])).rows[0].blocked) {blocked=true;break;}
    await new Promise(r=>setTimeout(r,25));
   }
   assert.equal(blocked,true,`${kind} first must block ${action}`);
   await one.exec('commit');await refused;await two.exec('rollback');
   assert.deepEqual(await businessSnapshot(),before);
   assert.deepEqual((await db.query('select * from ai_ops_p4b3.confirmations order by id')).rows,confirmations);
   await db.query('update ai_connect.clients set enabled=true where id=$1',[registered.client_id]);
  }
  t.diagnostic('PG17_REVOKE_DISABLE_FIRST_REFUSE_CONFIRM_EXECUTE_NO_WRITES');
 } finally {
  await one.exec('rollback').catch(()=>{});await two.exec('rollback').catch(()=>{});await one.close();await two.close();
  await db.query('update ai_connect.clients set enabled=true where id=$1',[registered.client_id]);
 }
}));
test('Sites candidate/draft input binds server snapshot; pending and committed resends keep ID/receipt',async()=>{
 const {trip,candidate}=await freshDraftTrip();
 const a=await authorize(['add_candidates','create_plan_draft','add_expense'],trip);
 // Use the same caller-scoped resolver used by deployment transports.
 const tokens=await exchange(a);
 const lookup={async lookup(hash){return asRole('ai_connect_broker',async()=>(await db.query("select g.id,g.user_id,g.member_id,g.trip_ids,g.operations,g.version from ai_connect.tokens t join ai_connect.grants g on g.id=t.grant_id where t.hash=$1 and not t.used and t.expires_at>now() and g.revoked_at is null",[hash])).rows[0]??null);}};
 const c=await connectionResolver(lookup,{async issue(){return 'offline-'+owner.user;}},()=>client).resolve(tokens.access_token);
 let rechecks=0;const originalRecheck=c.recheck;c.recheck=async()=>{rechecks++;await originalRecheck();};
 const invoke=async(op,input)=>{const before=rechecks;const result=await runOperation(c,op,input,config.issuer);assert.equal(rechecks,before+1);return result;};
 const service=await internalSession(client,'offline-'+owner.user);
 const before=process.env.AI_CONNECT_WRITES_ENABLED;process.env.AI_CONNECT_WRITES_ENABLED='true';
 try {
  for(const [op,input] of [
   ['add_candidates',{scope:{tripId:trip,requestId:'synthetic-sites-candidates'},candidates:[{clientRef:'s1',name:'合成新候選',category:'attraction'}],selectedRefs:['s1']}],
   ['create_plan_draft',{scope:{tripId:trip,requestId:'synthetic-sites-draft'},name:'合成 Sites 草案',active:false,placements:[{candidateId:candidate,day:1,start:'09:00',end:'10:00'}]}],
  ]) {
   const p=await invoke(op,input);
   assert.equal(p.data.confirmationUrl,`${config.issuer}/trip/${trip}/ai-confirm/${p.data.authorizationId}`);
   assert.equal((await invoke(op,input)).data.authorizationId,p.data.authorizationId);
   const saved=await client.rpc('ai_connect_proposal',{p_action:'read',p_id:p.data.authorizationId});assert.equal(saved.error,null);assert.ok(saved.data.content.scope.expectedVersion);
   await service.confirm(trip,p.data.authorizationId);const result=await service.execute({...saved.data.content,authorizationId:p.data.authorizationId});
   const replay=await invoke(op,input);assert.equal(replay.data.authorizationId,p.data.authorizationId);assert.deepEqual(replay.data.receipt.createdIds,result.data.receipt.createdIds);assert.ok(!('actorId' in replay.data.receipt));
   if(op==='add_candidates') {
    const independent=await asRole('authenticated',()=>db.query("select public.ai_create_proposal('prepare',p_grant=>$1,p_operation=>'add_expense',p_input=>$2) value",[a.grant,JSON.stringify({scope:input.scope,expense:{name:'合成獨立費用',amount:100,currency:'JPY',date:'2035-01-17'}})]));
    assert.notEqual(independent.rows[0].value.id,p.data.authorizationId);
   }
   const changed=op==='add_candidates'?{...input,selectedRefs:['other']}:{...input,name:'合成不同草案'};
   await assert.rejects(invoke(op,changed),/IDEMPOTENCY_CONTENT_CONFLICT|INVALID_INPUT/);
  }
 }finally {if(before===undefined) delete process.env.AI_CONNECT_WRITES_ENABLED;else process.env.AI_CONNECT_WRITES_ENABLED=before;}
});


test('remote shared MCP: real resolver/OAuth grant, scoped discovery, App confirm, replay, cancel and undo',async t=>{
 if(process.env.DB_TEST_TRAVEL_MATES!=='1') {t.skip('run with DB_TEST_TRAVEL_MATES=1 for 06 integration');return;}
 const previous={AI_CONNECT_ENABLED:process.env.AI_CONNECT_ENABLED,AI_CONNECT_ORIGIN:process.env.AI_CONNECT_ORIGIN,AI_CONNECT_WRITES_ENABLED:process.env.AI_CONNECT_WRITES_ENABLED};
 Object.assign(process.env,{AI_CONNECT_ENABLED:'true',AI_CONNECT_ORIGIN:config.issuer,AI_CONNECT_WRITES_ENABLED:'true'});
 try {
  const {trip}=await freshDraftTrip();
  const created=await client.rpc('app_mates_write',{p_trip:trip,p_id:null,p_version:0,p_request:randomUUID(),p_origin:'manual',p_value:{kind:'lodging',summary:{name:'合成共享住宿',check_in:'2035-01-16',check_out:'2035-01-20'},status:'pending',assignee:null},p_confirm:true});
  assert.equal(created.error,null);
  const old=await authorize(['list_trips','add_lodging'],trip);await exchange(old);
  const a=await authorize(['list_trips','get_itinerary','get_shared_summary','propose_shared_update'],trip),tokens=await exchange(a);
  assert.equal((await db.query('select revoked_at from ai_connect.grants where id=$1',[old.grant])).rows[0].revoked_at,null);
  const lookup={async lookup(hash){return asRole('ai_connect_broker',async()=>(await db.query("select g.id,g.user_id,g.member_id,g.trip_ids,g.operations,g.version from ai_connect.tokens t join ai_connect.grants g on g.id=t.grant_id where t.hash=$1 and not t.used and t.expires_at>now() and g.revoked_at is null",[hash])).rows[0]??null);}};
  const resolver=connectionResolver(lookup,{async issue(){return 'offline-'+owner.user;}},()=>client),handler=mcpHandler(resolver);
  const call=async(method,params)=>{const r=await handler(new Request(config.issuer+'/api/mcp',{method:'POST',headers:{authorization:'Bearer '+tokens.access_token,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}));assert.equal(r.status,200);return (await r.json()).result;};
  assert.deepEqual((await call('tools/list',{})).tools.map(t=>t.name),['list_trips','get_itinerary','get_shared_summary','propose_shared_update']);
  const invoke=async(name,input)=>{const r=await call('tools/call',{name,arguments:input});assert.equal(r.isError,false);return JSON.parse(r.content[0].text).data;};
  const summary=await invoke('get_shared_summary',{tripId:trip});assert.equal(summary.items.length,1);assert.ok(!('history' in summary));
  const before=(await db.query('select count(*)::int n from lodging_stays')).rows[0].n;
  const input={tripId:trip,itemId:created.data.id,expectedVersion:1,requestId:randomUUID(),patch:{status:'booked'}};
  const pending=await invoke('propose_shared_update',input);
  assert.equal(pending.status,'pending');assert.equal((await invoke('propose_shared_update',input)).proposalId,pending.proposalId);
  assert.equal((await db.query('select count(*)::int n from lodging_stays')).rows[0].n,before);
  const preview=await client.rpc('app_mates_proposal',{p_trip:trip,p_id:pending.proposalId,p_action:'read'});assert.equal(preview.data.value.status,'booked');
  const applied=await client.rpc('app_mates_proposal',{p_trip:trip,p_id:pending.proposalId,p_action:'confirm'});assert.equal(applied.error,null);
  assert.equal((await invoke('propose_shared_update',input)).receipt.history_id,applied.data.result.history_id);
  const undone=await client.rpc('app_mates_undo',{p_trip:trip,p_history:applied.data.result.history_id,p_request:randomUUID()});assert.equal(undone.error,null);
  const next=(await invoke('get_shared_summary',{tripId:trip})).items[0];assert.equal(next.status,'pending');
  const cancel=await invoke('propose_shared_update',{...input,requestId:randomUUID(),expectedVersion:next.version});
  assert.equal((await client.rpc('app_mates_proposal',{p_trip:trip,p_id:cancel.proposalId,p_action:'cancel'})).data.status,'cancelled');
  assert.equal((await invoke('get_shared_summary',{tripId:trip})).items[0].version,next.version);
  t.diagnostic('MATES_REMOTE_MCP_REAL_RESOLVER_APP_CONFIRM_REPLAY_CANCEL_UNDO');
 }finally {for(const [k,v] of Object.entries(previous))if(v===undefined)delete process.env[k];else process.env[k]=v;}
});

test('reverse rollback preserves business rows; repeated rollback; forward reapply',async()=>checkedStep('reverse rollback/reapply',async()=>{
 const before=await businessSnapshot();
 assert.equal((await db.query("select has_schema_privilege('ai_ops_confirmation_writer','public','CREATE') allowed")).rows[0].allowed,false);
 for(const name of [...files].reverse()) {await migration(name+'.rollback');await migration(name+'.rollback');}
 assert.deepEqual(await businessSnapshot(),before);
 assert.equal((await db.query("select count(*)::int n from pg_roles where rolname='ai_connect_proposal_reader'")).rows[0].n,0);
 for(const name of files) await migration(name);
}));

test('draft rollback restores delegated ACL grantors, owner and complete function definitions',async(t)=>checkedStep('delegated ACL rollback',async()=>{
 await migration('03_ai_drafts.rollback');
 // Match PG17's non-superuser session for fixture role creation and cleanup too.
 await db.exec(`set role ${quoteRole(migrationRole)}`);
 await db.exec(`create role synthetic_acl_delegate nologin;create role synthetic_acl_leaf nologin;create role synthetic_acl_end nologin;
  grant synthetic_acl_delegate,synthetic_acl_leaf to current_user with inherit false,set true;
  grant usage on schema public to synthetic_acl_delegate,synthetic_acl_leaf;`);
 await db.exec('reset role');
 const signatures=(await db.query("select oid::regprocedure::text signature from pg_proc where proname in ('ai_ops_p4b2_confirmation','ai_ops_p4b2_execute','ai_ops_p4b2_undo_preview') order by proname")).rows.map(r=>r.signature);
 for(const signature of signatures) {
  await db.exec(`set role ai_ops_confirmation_writer;grant execute on function ${signature} to synthetic_acl_delegate with grant option;reset role`);
  await db.exec(`set role synthetic_acl_delegate;grant execute on function ${signature} to synthetic_acl_leaf with grant option;reset role`);
  await db.exec(`set role synthetic_acl_leaf;grant execute on function ${signature} to synthetic_acl_end;reset role`);
 }
 const baseline=await Promise.all(signatures.map(functionSnapshot)),before=await businessSnapshot();
 const schemaACL=(await db.query("select nspacl from pg_namespace where nspname='public'")).rows;
 await migration('03_ai_drafts');
 // Saved ACL array order must not determine dependency restoration order.
 await db.exec('update ai_ops_p4b3.function_baseline set acl=array(select acl[i] from generate_subscripts(acl,1) i order by i desc)');
 // Add another dependent chain after installation to exercise cascading removal too.
 for(const signature of signatures) await db.exec(`set role synthetic_acl_delegate;grant execute on function ${signature} to anon;reset role`);
 await migration('03_ai_drafts.rollback');
 assert.deepEqual(await Promise.all(signatures.map(functionSnapshot)),baseline);
 assert.deepEqual((await db.query("select nspacl from pg_namespace where nspname='public'")).rows,schemaACL);
 assert.deepEqual(await businessSnapshot(),before);
 await migration('03_ai_drafts.rollback');
 assert.equal((await db.query("select count(*)::int n from pg_roles where rolname='ai_ops_p4b3_writer'")).rows[0].n,0);
 t.diagnostic('NON_SUPERUSER_DELEGATED_ACL_ROLLBACK_AND_ASSERTIONS_COMPLETE');
 await checkedStep('delegated ACL fixture cleanup',async()=>{
  await db.exec(`set role ${quoteRole(migrationRole)}`);
  assert.equal((await db.query('select rolsuper from pg_roles where rolname=current_user')).rows[0].rolsuper,false);
  // DROP OWNED checks inherited privileges for every role, not SET ROLE or ADMIN.
  // Grant these only after rollback assertions, including the terminal grantee.
  await db.exec('grant synthetic_acl_delegate,synthetic_acl_leaf,synthetic_acl_end to current_user with inherit true,set false');
  assert.equal((await db.query("select bool_and(pg_has_role(current_user,oid,'USAGE')) allowed from pg_roles where rolname in ('synthetic_acl_delegate','synthetic_acl_leaf','synthetic_acl_end')")).rows[0].allowed,true);
  await db.exec('drop owned by synthetic_acl_delegate,synthetic_acl_leaf,synthetic_acl_end;drop role synthetic_acl_end;drop role synthetic_acl_leaf;drop role synthetic_acl_delegate');
  await db.exec('reset role');
 });
 await migration('03_ai_drafts');
}));
