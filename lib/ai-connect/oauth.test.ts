import test from 'node:test';
import assert from 'node:assert/strict';
import { oauthConfig, authorizationInput, validateRedirect, OAuthStore } from './oauth.ts';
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
