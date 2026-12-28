import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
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
let f,db,store,client,owner,config,registered;
const files=['01_ai_connect','02_ai_confirmations','03_ai_drafts'];
const source=n=>readFile(new URL(`../../supabase/production/ai/${n}.sql`,import.meta.url),'utf8');
async function asRole(role,fn,actor=owner) {
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role})]);await db.exec(`set role ${role}`);
 try{return await fn();}finally{await db.exec('reset role');}
}
function rpcClient(actor) {
 const base=importTestClient(db,f.client(actor===owner?'organizer':'member'),actor);
 return {...base,rpc(name,args={}) {
  if(!name.startsWith('ai_connect_')) return base.rpc(name,args);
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
async function authorize(ops=['list_trips']) {
 const code=opaqueToken(),verifier=opaqueToken(),challenge=createHash('sha256').update(verifier).digest('base64url');
 const r=await client.rpc('ai_connect_authorize',{p_client:registered.client_id,p_trips:[f.fixture.trip],p_operations:ops,p_resource:config.resource,p_hash:hashToken(code),p_redirect:'https://callback.example.test/oauth',p_challenge:challenge});
 assert.equal(r.error,null);return {code,verifier,grant:r.data};
}
const exchange=(a,more={})=>store.exchange(new URLSearchParams({grant_type:'authorization_code',client_id:registered.client_id,resource:config.resource,redirect_uri:'https://callback.example.test/oauth',code:a.code,code_verifier:a.verifier,...more}),config);
const refresh=(token)=>store.exchange(new URLSearchParams({grant_type:'refresh_token',client_id:registered.client_id,resource:config.resource,refresh_token:token}),config);
before(async()=>{
 f=await pgliteFixture({disposableReal:true});db=f.db;owner=f.fixture.actors[0];
 for(const name of files) {await db.exec(await source(name));await db.exec(await source(name));}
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
  const consent=await oauthEndpoint(new Request(config.issuer+'/api/ai/connect/consent',{method:'POST',headers:appHeaders,body:JSON.stringify({query:query.toString(),tripIds:[f.fixture.trip],operations:['list_trips','list_drafts']})}),'consent',deps);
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
test('PG17 two backends serialize grant revocation and client disable against draft execution',{skip:!process.env.DB_TEST_URL},async(t)=>{
 // Only the disposable PG17 runner supplies openPeer and passes the loopback guard.
 assert.equal(typeof db.openPeer,'function');
 await db.query('delete from trip_itinerary where plan_id=$1',[f.fixture.draft]);await db.query('delete from trip_plans where id=$1',[f.fixture.draft]);
 const a=await authorize(['create_plan_draft']),service=await internalSession(client,'offline-'+owner.user);
 const candidate=(await db.query('select id from trip_bucket_list where trip_id=$1 and deleted_at is null order by id limit 1',[f.fixture.trip])).rows[0].id;
 const content={operation:'create_plan_draft',scope:{tripId:f.fixture.trip,requestId:'synthetic-lock-order',expectedVersion:await service.version(f.fixture.trip)},name:'合成鎖定草案',active:false,placements:[{candidateId:candidate,day:3,start:'10:00',end:'11:00'}]};
 const preview=await service.prepare(content);
 assert.equal((await client.rpc('ai_connect_proposal',{p_action:'create',p_id:preview.authorizationId,p_grant:a.grant,p_trip:f.fixture.trip,p_operation:'create_plan_draft',p_content:content,p_preview:preview})).error,null);
 await service.confirm(f.fixture.trip,preview.authorizationId);
 const one=await db.openPeer(),two=await db.openPeer();
 const waitBlocked=async pid=>{
  const deadline=Date.now()+3000;
  while(Date.now()<deadline) {if((await db.query("select wait_event_type='Lock' as blocked from pg_stat_activity where pid=$1",[pid])).rows[0]?.blocked) return;await new Promise(r=>setTimeout(r,25));}
  assert.fail('second backend did not block on shared grant/client lock');
 };
 const begin=async()=>{await one.exec('begin');await one.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:owner.user,role:'authenticated'})]);await one.exec("set local role authenticated;set local statement_timeout='8s'");};
 try {
  await begin();
  const applied=(await one.query("select public.ai_ops_p4b3_draft($1,'execute',$2,$3::jsonb) result",[f.fixture.trip,preview.authorizationId,JSON.stringify(content)])).rows[0].result;
  assert.ok(applied.result.draftId);
  const pid=(await two.query('select pg_backend_pid() pid')).rows[0].pid;
  const revoking=two.query('update ai_connect.grants set revoked_at=now() where id=$1',[a.grant]);
  await waitBlocked(pid);await one.exec('commit');await revoking;
  await assert.rejects(service.execute({...content,authorizationId:preview.authorizationId}),/PROPOSAL_REFUSED/);
  await db.query('update ai_connect.grants set revoked_at=null where id=$1',[a.grant]);
  await begin();await one.query("select public.ai_ops_p4b3_draft($1,'execute',$2,$3::jsonb)",[f.fixture.trip,preview.authorizationId,JSON.stringify(content)]);
  const disabling=two.query('update ai_connect.clients set enabled=false where id=$1',[registered.client_id]);
  await waitBlocked(pid);await one.exec('commit');await disabling;
  await assert.rejects(service.execute({...content,authorizationId:preview.authorizationId}),/PROPOSAL_REFUSED/);
  t.diagnostic('PG17_AI_GRANT_AND_CLIENT_LOCK_ORDER_PROVEN');
 } finally {await one.exec('rollback');await one.close();await two.close();await db.query('update ai_connect.clients set enabled=true where id=$1',[registered.client_id]);}
});
test('PG17 revoke or disable first blocks then refuses confirm and execute without changing rows',{skip:!process.env.DB_TEST_URL},async(t)=>{
 assert.equal(typeof db.openPeer,'function');
 const one=await db.openPeer(),two=await db.openPeer(),service=await internalSession(client,'offline-'+owner.user);
 const candidate=(await db.query('select id from trip_bucket_list where trip_id=$1 and deleted_at is null order by id limit 1',[f.fixture.trip])).rows[0].id;
 const pid=(await two.query('select pg_backend_pid() pid')).rows[0].pid;
 try {
  for(const kind of ['revoke','disable']) for(const action of ['confirm','execute']) {
   const a=await authorize(['create_plan_draft']);
   const content={operation:'create_plan_draft',scope:{tripId:f.fixture.trip,requestId:`synthetic-first-${kind}-${action}`,expectedVersion:await service.version(f.fixture.trip)},name:'合成先撤權',active:false,placements:[{candidateId:candidate,day:3,start:'10:00',end:'11:00'}]};
   const preview=await service.prepare(content);
   assert.equal((await client.rpc('ai_connect_proposal',{p_action:'create',p_id:preview.authorizationId,p_grant:a.grant,p_trip:f.fixture.trip,p_operation:'create_plan_draft',p_content:content,p_preview:preview})).error,null);
   if(action==='execute') await service.confirm(f.fixture.trip,preview.authorizationId);
   const before=await businessSnapshot(),confirmations=(await db.query('select * from ai_ops_p4b3.confirmations order by id')).rows;
   await one.exec('begin');
   if(kind==='revoke') await one.query('update ai_connect.grants set revoked_at=now() where id=$1',[a.grant]);
   else await one.query('update ai_connect.clients set enabled=false where id=$1',[registered.client_id]);
   await two.exec('begin');
   await two.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:owner.user,role:'authenticated'})]);
   await two.exec("set local role authenticated;set local statement_timeout='8s'");
   const refused=assert.rejects(two.query('select public.ai_ops_p4b3_draft($1,$2,$3,$4::jsonb)',[f.fixture.trip,action,preview.authorizationId,JSON.stringify(content)]),/PROPOSAL_REFUSED/);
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
  await one.exec('rollback');await two.exec('rollback');await one.close();await two.close();
  await db.query('update ai_connect.clients set enabled=true where id=$1',[registered.client_id]);
 }
});
test('reverse rollback preserves business rows; repeated rollback; forward reapply',async()=>{
 const before=await businessSnapshot();
 for(const name of [...files].reverse()) {const sql=await source(name+'.rollback');await db.exec(sql);await db.exec(sql);}
 assert.deepEqual(await businessSnapshot(),before);
 assert.equal((await db.query("select count(*)::int n from pg_roles where rolname='ai_connect_proposal_reader'")).rows[0].n,0);
 for(const name of files) await db.exec(await source(name));
});

test('draft rollback restores delegated ACL grantors, owner and complete function definitions',async()=>{
 await db.exec(await source('03_ai_drafts.rollback'));
 await db.exec(`create role synthetic_acl_delegate nologin;create role synthetic_acl_leaf nologin;create role synthetic_acl_end nologin;
  grant synthetic_acl_delegate,synthetic_acl_leaf to current_user with inherit false,set true;
  grant usage on schema public to synthetic_acl_delegate,synthetic_acl_leaf;`);
 const signatures=(await db.query("select oid::regprocedure::text signature from pg_proc where proname in ('ai_ops_p4b2_confirmation','ai_ops_p4b2_execute','ai_ops_p4b2_undo_preview') order by proname")).rows.map(r=>r.signature);
 for(const signature of signatures) {
  await db.exec(`grant execute on function ${signature} to synthetic_acl_delegate with grant option`);
  await db.exec(`set role synthetic_acl_delegate;grant execute on function ${signature} to synthetic_acl_leaf with grant option;reset role`);
  await db.exec(`set role synthetic_acl_leaf;grant execute on function ${signature} to synthetic_acl_end;reset role`);
 }
 const baseline=await Promise.all(signatures.map(functionSnapshot)),before=await businessSnapshot();
 await db.exec(await source('03_ai_drafts'));
 // Saved ACL array order must not determine dependency restoration order.
 await db.exec('update ai_ops_p4b3.function_baseline set acl=array(select acl[i] from generate_subscripts(acl,1) i order by i desc)');
 // Add another dependent chain after installation to exercise cascading removal too.
 for(const signature of signatures) await db.exec(`set role synthetic_acl_delegate;grant execute on function ${signature} to anon;reset role`);
 await db.exec(await source('03_ai_drafts.rollback'));
 assert.deepEqual(await Promise.all(signatures.map(functionSnapshot)),baseline);
 assert.deepEqual(await businessSnapshot(),before);
 await db.exec(await source('03_ai_drafts.rollback'));
 await db.exec('drop owned by synthetic_acl_delegate,synthetic_acl_leaf,synthetic_acl_end;drop role synthetic_acl_end;drop role synthetic_acl_leaf;drop role synthetic_acl_delegate');
 await db.exec(await source('03_ai_drafts'));
});
