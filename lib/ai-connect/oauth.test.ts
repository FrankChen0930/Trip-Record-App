import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { oauthConfig, authorizationInput, validateRedirect, OAuthStore, proposalsSupported } from './oauth.ts';
import { oauthEndpoint, boundedJson } from './http.ts';
import { localImportEnabled } from '../import/supabase.ts';
const config=oauthConfig({AI_CONNECT_ENABLED:'true',AI_CONNECT_ORIGIN:'https://app.example.test',AI_CONNECT_ALLOWED_REDIRECT_URIS:'https://callback.example.test/oauth'});
const query=()=>new URLSearchParams({client_id:'44000000-0000-4000-8000-000000000001',redirect_uri:config.redirects[0],response_type:'code',code_challenge:'x'.repeat(43),code_challenge_method:'S256',state:'synthetic-state',scope:'list_trips',resource:config.resource});
test('OAuth exact allowlist, canonical issuer/resource, S256 only, no duplicate or foreign parameters',()=>{
 assert.equal(authorizationInput(query(),config).state,'synthetic-state');
 for(const [key,value] of [['resource','https://foreign.example.test'],['code_challenge_method','plain'],['redirect_uri',config.redirects[0]+'/other'],['response_type','token'],['scope','admin'],['userId','synthetic']]) {const p=query();p.set(key,value);assert.throws(()=>authorizationInput(p,config));}
 const duplicate=query();duplicate.append('client_id',duplicate.get('client_id')!);assert.throws(()=>authorizationInput(duplicate,config));
 assert.throws(()=>oauthConfig({}));assert.throws(()=>oauthConfig({AI_CONNECT_ENABLED:'true',AI_CONNECT_ORIGIN:'https://app.example.test/path'}));
 assert.throws(()=>validateRedirect('https://callback.example.test/oauth#token',['https://callback.example.test/oauth#token']));
});
test('DCR refuses unapproved redirects, secrets and unsupported metadata before DB',async()=>{
 let calls=0;const store=new OAuthStore({async transaction(){calls++;throw new Error('NO_DB');}});
 for(const body of [{client_name:'合成',redirect_uris:['https://evil.example.test']},{client_name:'合成',redirect_uris:config.redirects,token_endpoint_auth_method:'client_secret_post'},{client_name:'合成',redirect_uris:config.redirects,client_secret:'synthetic'}]) await assert.rejects(store.register(body,config));
 assert.equal(calls,0);
});
test('bounded parser checks observed bytes and rejects array envelopes',async()=>{
 await assert.rejects(boundedJson(new Request(config.issuer,{method:'POST',body:'[1]'})));
 await assert.rejects(boundedJson(new Request(config.issuer,{method:'POST',body:JSON.stringify({x:'a'.repeat(17000)})})));
});
test('deployment metadata route fails closed without configuration, no issuer or DB fallback',async()=>{
 const old=process.env.AI_CONNECT_ENABLED;delete process.env.AI_CONNECT_ENABLED;
 try {const {GET}=await import('../../app/.well-known/oauth-authorization-server/route.ts');const r=await GET(new Request(config.issuer+'/.well-known/oauth-authorization-server'));assert.equal(r.status,503);assert.equal(r.headers.get('cache-control'),'no-store');}
 finally {if(old===undefined) delete process.env.AI_CONNECT_ENABLED;else process.env.AI_CONNECT_ENABLED=old;}
});
test('token route rejects cross-origin and non-form requests before store',async()=>{
 const old={AI_CONNECT_ENABLED:process.env.AI_CONNECT_ENABLED,AI_CONNECT_ORIGIN:process.env.AI_CONNECT_ORIGIN};Object.assign(process.env,{AI_CONNECT_ENABLED:'true',AI_CONNECT_ORIGIN:config.issuer});
 try {
  const r=await oauthEndpoint(new Request(config.issuer+'/oauth/token',{method:'POST',headers:{origin:'https://evil.example.test'},body:'x'}),'token');assert.equal(r.status,403);
  assert.equal((await oauthEndpoint(new Request(config.issuer+'/oauth/token',{method:'POST',body:'{}'}),'token')).status,400);
 } finally {for(const [k,v] of Object.entries(old)) if(v===undefined) delete process.env[k];else process.env[k]=v;}
});
test('production import requires explicit server enablement and never chooses a mock when public flag is on',()=>{
 assert.throws(()=>localImportEnabled({NODE_ENV:'production',NEXT_PUBLIC_FEATURE_AI_IMPORT:'1'}),/CONFIGURATION_REQUIRED/);
 assert.equal(localImportEnabled({NODE_ENV:'production',NEXT_PUBLIC_FEATURE_AI_IMPORT:'1',AI_IMPORT_ENABLED:'true'}),true);
 assert.equal(localImportEnabled({NODE_ENV:'production',AI_IMPORT_ENABLED:'true'}),false);
});
const backendConfig={AI_CONNECT_ENABLED:'true',AI_CONNECT_ORIGIN:config.issuer,AI_CONNECT_WRITES_ENABLED:'true',AI_CONNECT_BROKER_DATABASE_URL:'postgresql://synthetic@127.0.0.1/synthetic',AI_CONNECT_SUPABASE_URL:'https://synthetic.example.test',AI_CONNECT_SUPABASE_ANON_KEY:'sb_publishable_synthetic',AI_CONNECT_SUPABASE_JWT_SECRET:'s'.repeat(32)};
test('discovery fails closed for unavailable database capabilities and keeps read scopes',async()=>{
 const old=Object.fromEntries(Object.keys(backendConfig).map(k=>[k,process.env[k]]));
 Object.assign(process.env,backendConfig);
 try {for(const enabled of [false,true]) {
  process.env.AI_CONNECT_WRITES_ENABLED=String(enabled);
  const r=await oauthEndpoint(new Request(config.issuer+'/.well-known/oauth-authorization-server'),'metadata',{store:new OAuthStore({async transaction(){throw new Error('DISCOVERY_MUST_NOT_CONNECT');}})});const b=await r.json();
  assert.deepEqual(b.trip_record_proposals_supported,[]);
  for(const op of ['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts']) assert.ok(b.scopes_supported.includes(op));assert.equal(b.scopes_supported.includes('add_expense'),false);
 }} finally {for(const [k,v] of Object.entries(old)) if(v===undefined) delete process.env[k];else process.env[k]=v;}
});
test('refresh refuses narrowing and widening, accepts equal scope sets or omitted scope',async()=>{
 let writes=0;
 const row={client_id:query().get('client_id'),resource:config.resource,enabled:true,revoked_at:null,expires_at:new Date(Date.now()+60000).toISOString(),grant_expiry:new Date(Date.now()+60000).toISOString(),operations:['list_trips','create_trip'],kind:'refresh',used:false,grant_id:'synthetic'};
 const store=new OAuthStore({async transaction(run){return run({async query(sql){if(sql.startsWith('select')) return {rows:[row]};writes++;return {rows:[]};}});}});
 const params=new URLSearchParams({grant_type:'refresh_token',client_id:row.client_id!,resource:config.resource,refresh_token:'a'.repeat(43),scope:'list_trips add_expense'});
 await assert.rejects(store.exchange(params,config),/invalid_scope/);assert.equal(writes,0);
 params.set('scope','list_trips');await assert.rejects(store.exchange(params,config),/invalid_scope/);assert.equal(writes,0);
 params.set('scope','create_trip list_trips');assert.equal((await store.exchange(params,config)).scope,'list_trips create_trip');
 params.delete('scope');assert.equal((await store.exchange(params,config)).scope,'list_trips create_trip');assert.equal(writes,4);
});
test('consent forwards explicit future mode and the narrowed operations for a zero-trip account',async()=>{
 const {default:assert}=await import('node:assert/strict');
 const old={AI_CONNECT_WRITES_ENABLED:process.env.AI_CONNECT_WRITES_ENABLED,AI_CONNECT_ENABLED:process.env.AI_CONNECT_ENABLED,AI_CONNECT_ORIGIN:process.env.AI_CONNECT_ORIGIN,AI_CONNECT_ALLOWED_REDIRECT_URIS:process.env.AI_CONNECT_ALLOWED_REDIRECT_URIS};
 Object.assign(process.env,{AI_CONNECT_WRITES_ENABLED:'true',AI_CONNECT_ENABLED:'true',AI_CONNECT_ORIGIN:config.issuer,AI_CONNECT_ALLOWED_REDIRECT_URIS:config.redirects.join(',')});
 let consentCalls=0;
 const store={async client(){return {name:'合成連線'};}} as unknown as OAuthStore;
 const authenticate=async()=>({userId:'44000000-0000-4000-8000-000000000002',memberId:'44000000-0000-4000-8000-000000000003',client:{async rpc(name:string,args:Record<string,unknown>){if(name==='ai_connect_proposals_supported')return {data:['create_trip','add_flight','add_lodging'],error:null};assert.equal(name,'ai_connect_authorize');assert.equal(args.p_mode,'created');assert.deepEqual(args.p_trips,[]);assert.deepEqual(args.p_operations,['create_trip']);consentCalls++;return {data:'synthetic',error:null};}}}) as unknown as Awaited<ReturnType<typeof import('../serverAuth.ts').requireMember>>;
 try {
  const q=query();q.set('scope','list_trips create_trip add_flight add_lodging');
  const make=(more:object={})=>new Request(config.issuer+'/api/ai/connect/consent',{method:'POST',headers:{origin:config.issuer,'content-type':'application/json'},body:JSON.stringify({query:q.toString(),tripIds:[],operations:['create_trip'],grantMode:'created',excludedTripIds:[],...more})});
  assert.equal((await oauthEndpoint(make(),'consent',{store,authenticate})).status,200);assert.equal(consentCalls,1);
  assert.equal((await oauthEndpoint(make({operations:['undo_action']}),'consent',{store,authenticate})).status,400);assert.equal(consentCalls,1);
 } finally {for(const [k,v] of Object.entries(old)) if(v===undefined) delete process.env[k];else process.env[k]=v;}
});
test('unconfigured write backend advertises no proposals or write scopes and preserves reads',async()=>{
 const old={AI_CONNECT_ENABLED:process.env.AI_CONNECT_ENABLED,AI_CONNECT_ORIGIN:process.env.AI_CONNECT_ORIGIN,AI_CONNECT_WRITES_ENABLED:process.env.AI_CONNECT_WRITES_ENABLED};
 Object.assign(process.env,{AI_CONNECT_ENABLED:'true',AI_CONNECT_ORIGIN:config.issuer,AI_CONNECT_WRITES_ENABLED:'true'});
 try {
  const store=new OAuthStore({async transaction(){throw new Error('NOT_CONFIGURED');}});
  for(const action of ['metadata','resource'] as const) {
   const r=await oauthEndpoint(new Request(config.issuer+'/.well-known/'+action),action,{store});assert.equal(r.status,200);const b=await r.json();
   if(action==='metadata') assert.deepEqual(b.trip_record_proposals_supported,[]);
   assert.ok(b.scopes_supported.includes('list_trips'));assert.ok(!b.scopes_supported.includes('add_expense'));assert.ok(!b.scopes_supported.includes('add_candidates'));assert.ok(!b.scopes_supported.includes('undo_action'));
  }
 }finally {for(const [k,v] of Object.entries(old)) if(v===undefined) delete process.env[k];else process.env[k]=v;}
});

test('proposal discovery fails closed for each missing/invalid resolver prerequisite',()=>{
 assert.ok(proposalsSupported(backendConfig).length);
 for(const key of Object.keys(backendConfig)) assert.deepEqual(proposalsSupported({...backendConfig,[key]:''}),[],key);
 for(const invalid of [{AI_CONNECT_SUPABASE_URL:'https://synthetic.example.test/path'},{AI_CONNECT_SUPABASE_ANON_KEY:'invalid'},{AI_CONNECT_SUPABASE_JWT_SECRET:'short'},{AI_CONNECT_BROKER_DATABASE_URL:'postgresql://synthetic@remote.example.test/synthetic'},{AI_CONNECT_ORIGIN:'https://synthetic.example.test/path'}]) assert.deepEqual(proposalsSupported({...backendConfig,...invalid}),[]);
});

test('pending authorization code activates only after expiry, client, redirect and PKCE checks',async()=>{
 const verifier='v'.repeat(43),code='a'.repeat(43),calls:string[]=[];
 const row={client_id:query().get('client_id'),resource:config.resource,enabled:true,revoked_at:Infinity,pending:true,expires_at:new Date(Date.now()+60000).toISOString(),grant_expiry:new Date(Date.now()+60000).toISOString(),operations:['list_trips'],used:false,grant_id:'synthetic',redirect_uri:config.redirects[0],challenge:createHash('sha256').update(verifier).digest('base64url')};
 const store=new OAuthStore({async transaction(run){return run({async query(sql){calls.push(sql);return {rows:sql.startsWith('select t.*')?[row]:[]};}});}});
 const params=new URLSearchParams({grant_type:'authorization_code',client_id:row.client_id!,resource:config.resource,redirect_uri:row.redirect_uri,code,code_verifier:verifier});
 for(const invalid of [{code_verifier:'z'.repeat(43)},{redirect_uri:'https://foreign.example.test/oauth'},{client_id:'44000000-0000-4000-8000-000000000002'}]) {
  calls.length=0;await assert.rejects(store.exchange(new URLSearchParams({...Object.fromEntries(params),...invalid}),config),/invalid_grant/);
  assert.ok(calls.every(sql=>sql.startsWith('select') && !sql.includes('ai_connect_activate')));
 }
 const expiry=row.expires_at;row.expires_at=new Date(Date.now()-1000).toISOString();calls.length=0;
 await assert.rejects(store.exchange(params,config),/invalid_grant/);assert.ok(!calls.some(sql=>sql.includes('ai_connect_activate')));row.expires_at=expiry;
 calls.length=0;await store.exchange(params,config);
 assert.ok(calls[2].startsWith('update ai_connect.codes set used=true'));assert.equal(calls[3],'select public.ai_connect_activate($1)');assert.ok(calls[4].startsWith('insert into ai_connect.tokens'));
});
