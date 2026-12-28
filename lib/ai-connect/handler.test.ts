import test from 'node:test';
import assert from 'node:assert/strict';
import { supabaseUserIssuer, configuredResolver, brokerLookup } from './runtime.ts';
import { readOnlyHandler } from './handler.ts';
test('read-only default refuses before resolver or request parsing',async()=>{
 let calls=0;
 const h=readOnlyHandler({enabled:false,hosts:[],resolver:{async resolve(){calls++;throw Error();}}});
 const r=await h(new Request('https://synthetic.invalid/api/ai/v1/operations'));
 assert.equal(r.status,503);assert.equal(calls,0);
 const body=await r.json();assert.equal(body.error.code,'ENTRY_DISABLED');assert.ok(body.requestId);
 assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('x-request-id'),body.requestId);
});

test('configured issuer emits only short lived authenticated user claims; missing or insecure configuration refuses',async()=>{
 const user='4c100000-0000-4000-8000-000000000001';
 const issuer=supabaseUserIssuer('synthetic-test-signing-secret-never-used-by-deployment');
 const token=await issuer.issue(user);
 const [header,payload,signature]=token.split('.');
 assert.deepEqual(JSON.parse(Buffer.from(header,'base64url').toString()),{alg:'HS256',typ:'JWT'});
 const claims=JSON.parse(Buffer.from(payload,'base64url').toString());
 assert.deepEqual(Object.keys(claims).sort(),['sub','role','aud','iat','exp'].sort());
 assert.equal(claims.sub,user);assert.equal(claims.role,'authenticated');assert.equal(claims.aud,'authenticated');
 assert.equal(claims.exp-claims.iat,60);assert.equal(Buffer.from(signature,'base64url').length,32);
 assert.throws(()=>supabaseUserIssuer(''),/CONFIGURATION_REQUIRED/);
 assert.throws(()=>configuredResolver({}),/CONFIGURATION_REQUIRED/);
 const config={AI_CONNECT_BROKER_DATABASE_URL:'postgresql://127.0.0.1/postgres',AI_CONNECT_SUPABASE_URL:'http://127.0.0.1',AI_CONNECT_SUPABASE_ANON_KEY:'synthetic-not-an-anon-key',AI_CONNECT_SUPABASE_JWT_SECRET:'synthetic-test-signing-secret-never-used-by-deployment'};
 assert.throws(()=>configuredResolver(config),/PUBLIC_API_KEY_REQUIRED/);
 assert.throws(()=>configuredResolver({...config,AI_CONNECT_SUPABASE_ANON_KEY:`x.${Buffer.from(JSON.stringify({role:'service_role'})).toString('base64url')}.x`}),/PUBLIC_API_KEY_REQUIRED/);
 assert.throws(()=>brokerLookup('postgresql://synthetic.invalid/postgres'),/TLS_REQUIRED/);
});
