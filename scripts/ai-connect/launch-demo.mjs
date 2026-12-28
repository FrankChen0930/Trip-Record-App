/** Coordinator ONLY: new disposable p, same deployment handlers over loopback HTTP.
 * No cloud, no Google, no Next browser rendering. Never imported by the App. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {createHash} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {perfTarget} from '../local/perf-sql.mjs';
import {guard,sql} from '../local/common.mjs';
import {literal as q} from '../local/verify-support.mjs';
import {seedReal,loadReal,exactApi,authReady} from '../ai-ops/real.mjs';
import {resumeActor} from '../import/real-fixture.mjs';
const pass=label=>console.log('PASS '+label);
async function main() {
 process.env.LOCAL_DEBUG='0';guard();assert.deepEqual(process.argv.slice(2),['--layer','p']);
 assert.notEqual(process.env.NODE_ENV,'production');
 const s=perfTarget();exactApi(s);await authReady(s);
 // Refuse pre-existing experiment/production AI objects. This command owns only a new p.
 assert.equal(sql(s.DB_URL,"select to_regnamespace('ai_connect') is null and to_regnamespace('ai_ops_p4b2') is null and to_regnamespace('ai_ops_p4b3') is null;",{readonly:true}).trim(),'t');
 await seedReal();const fixture=loadReal(s);
 for(const name of ['01_ai_connect','02_ai_confirmations','03_ai_drafts']) sql(s.DB_URL,await readFile(new URL(`../../supabase/production/ai/${name}.sql`,import.meta.url),'utf8'));
 sql(s.DB_URL,'update app_import.state set enabled=true;');
 const owner=await resumeActor(s,fixture.actors[0]);
 const password=randomBytes(32).toString('base64url'),brokerUrl=new URL(s.DB_URL);
 brokerUrl.username='ai_connect_launch_probe';brokerUrl.password=password;
 sql(s.DB_URL,`create role ai_connect_launch_probe login inherit nosuperuser nobypassrls nocreatedb nocreaterole password ${q(password)};grant ai_connect_broker to ai_connect_launch_probe;`);
 const origin='http://127.0.0.1:3200',callback=origin+'/synthetic-callback';
 Object.assign(process.env,{NODE_ENV:'test',AI_CONNECT_ENABLED:'true',AI_CONNECT_WRITES_ENABLED:'true',AI_CONNECT_ORIGIN:origin,AI_CONNECT_ALLOWED_REDIRECT_URIS:callback,AI_CONNECT_BROKER_DATABASE_URL:brokerUrl.href,AI_CONNECT_SUPABASE_URL:s.API_URL,AI_CONNECT_SUPABASE_ANON_KEY:s.ANON_KEY,AI_CONNECT_SUPABASE_JWT_SECRET:s.JWT_SECRET,NEXT_PUBLIC_SUPABASE_URL:s.API_URL,NEXT_PUBLIC_SUPABASE_ANON_KEY:s.ANON_KEY});
 assert.ok(s.JWT_SECRET);
 // Import actual route functions only after configuring the disposable issuer.
 const http=await import('../../lib/ai-connect/http.ts');
 const mcp=await import('../../app/api/mcp/route.ts');
 const api=await import('../../app/api/ai/v1/operations/route.ts');
 const proposals=await import('../../app/api/ai/connect/proposals/[id]/route.ts');
 const server=createServer(async(req,res)=>{
  try {
   assert.equal(req.headers.host,'127.0.0.1:3200');
   const chunks=[];let length=0;for await(const chunk of req) {length+=chunk.length;if(length>16384) throw Error('BODY_LIMIT');chunks.push(chunk);}
   const request=new Request(origin+req.url,{method:req.method,headers:req.headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})});
   const path=new URL(request.url).pathname;
   let response;
   if(path==='/api/mcp') response=await mcp.POST(request);
   else if(path==='/api/ai/v1/operations') response=await api.POST(request);
   else if(path==='/oauth/authorize') response=await http.consentPreview(request);
   else if(path==='/api/ai/connect/consent') response=await http.oauthEndpoint(request,'consent');
   else if(path==='/api/ai/connect/connections') response=await http.oauthEndpoint(request,'connections');
   else if(/^\/api\/ai\/connect\/proposals\/[a-f0-9-]+$/.test(path)) response=await proposals[req.method](request,{params:Promise.resolve({id:path.split('/').at(-1)})});
   else {const action={'/oauth/register':'register','/oauth/token':'token','/oauth/revoke':'revoke','/.well-known/oauth-authorization-server':'metadata','/.well-known/oauth-protected-resource':'resource'}[path];response=action?await http.oauthEndpoint(request,action):new Response(null,{status:404});}
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  }catch {res.writeHead(500);res.end('{"error":"TEST_HANDLER_FAILED"}');}
 });
 let sdk;
 const getJson=async(path,init)=>{const r=await fetch(origin+path,{redirect:'error',...init});assert.equal(r.status,200);return r.json();};
 const appHeaders={authorization:'Bearer '+owner.session.access_token,origin,'content-type':'application/json'};
 try {
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(3200,'127.0.0.1',resolve);});
  pass('test-only loopback route harness; real local Supabase Auth');
  // PostgREST cache reload is asynchronous; do not alter the authenticated 8 s timeout.
  let ready=false;for(let i=0;i<40;i++){const r=await fetch(origin+'/api/ai/connect/connections',{headers:appHeaders});if(r.ok){ready=true;break;}await new Promise(resolveWait=>setTimeout(resolveWait,250));}assert.ok(ready);
  const meta=await getJson('/.well-known/oauth-authorization-server');assert.equal(meta.issuer,origin);
  const registered=await fetch(origin+'/oauth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_name:'合成 Claude SDK',redirect_uris:[callback]})});assert.equal(registered.status,201);const client=await registered.json();
  const verifier=randomBytes(32).toString('base64url');
  const query=new URLSearchParams({client_id:client.client_id,redirect_uri:callback,response_type:'code',code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',state:'synthetic-state',scope:'list_trips list_drafts create_plan_draft',resource:origin+'/api/mcp'});
  const preview=await getJson('/oauth/authorize?'+query,{headers:appHeaders});assert.ok(preview.trips.some(t=>t.id===fixture.trip));
  const consent=await getJson('/api/ai/connect/consent',{method:'POST',headers:appHeaders,body:JSON.stringify({query:query.toString(),tripIds:[fixture.trip],operations:['list_trips','list_drafts','create_plan_draft']})});
  const redirect=new URL(consent.redirect);assert.equal(redirect.origin,origin);assert.equal(redirect.searchParams.get('state'),'synthetic-state');
  const tokens=await getJson('/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:client.client_id,resource:origin+'/api/mcp',redirect_uri:callback,code:redirect.searchParams.get('code'),code_verifier:verifier})});
  pass('HTTP authorization preview, consent, PKCE and token');
  sdk=new Client({name:'synthetic-launch-client',version:'1.0.0'});
  await sdk.connect(new StreamableHTTPClientTransport(new URL(origin+'/api/mcp'),{requestInit:{headers:{Authorization:'Bearer '+tokens.access_token}}}));
  const call=async(name,args={})=>JSON.parse((await sdk.callTool({name,arguments:args})).content[0].text);
  const trips=await call('list_trips');assert.equal(trips.ok,true);assert.deepEqual(trips.data.items.map(t=>t.id),[fixture.trip]);assert.equal(trips.data.items[0].name,'合成韓國行');pass('MCP caller-RLS reads Korea trip');
  const input={scope:{tripId:fixture.trip,requestId:'synthetic-launch-rainy-four'},name:'合成雨天四站草案',active:false,placements:[['10:00','11:00'],['12:00','13:00'],['14:00','15:00'],['16:00','17:00']].map(([start,end],n)=>({candidateId:fixture.candidates[n%fixture.candidates.length],day:3,start,end}))};
  const proposed=await call('create_plan_draft',input);assert.equal(proposed.ok,true);assert.equal(proposed.data.status,'pending');
  const confirmation=new URL(proposed.data.confirmationUrl);assert.equal(confirmation.origin,origin);
  const id=proposed.data.authorizationId;
  const appPreview=await getJson('/api/ai/connect/proposals/'+id,{headers:appHeaders});assert.equal(appPreview.tripId,fixture.trip);
  const applied=await getJson('/api/ai/connect/proposals/'+id,{method:'POST',headers:appHeaders,body:'{}'});assert.equal(applied.data.receipt.createdIds.length,5);
  const drafts=await call('list_drafts',{tripId:fixture.trip});assert.ok(drafts.data.items.some(t=>t.id===applied.data.receipt.draftId));pass('pending four-stop draft -> App-side confirm -> MCP reads new draft');
  const connections=await getJson('/api/ai/connect/connections',{headers:appHeaders});const grant=connections.items.find(c=>c.client==='合成 Claude SDK');assert.ok(grant);
  await getJson('/api/ai/connect/connections',{method:'POST',headers:appHeaders,body:JSON.stringify({grantId:grant.id})});
  const denied=await fetch(origin+'/api/mcp',{method:'POST',headers:{authorization:'Bearer '+tokens.access_token,'content-type':'application/json'},body:'{}'});assert.equal(denied.status,401);pass('App revocation -> MCP HTTP 401');
  const late=await fetch(origin+'/api/ai/connect/proposals/'+id,{method:'POST',headers:appHeaders,body:'{}'});assert.equal(late.status,403);pass('revoked proposal refuses replay');
 } finally {
  await sdk?.close();await new Promise(r=>server.close(r));
  await http.closeOAuthStore();await (await import('../../lib/ai-connect/configured.ts')).closeProductionResolver();
  sql(s.DB_URL,'revoke ai_connect_broker from ai_connect_launch_probe;drop role ai_connect_launch_probe;');
 }
}
main().catch(()=>{console.log('FAIL LAUNCH_AI_LOCAL_ONLY (no credentials printed)');process.exitCode=1;});
