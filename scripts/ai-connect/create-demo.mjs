/** Coordinator ONLY: new disposable p, same deployment handlers over loopback HTTP.
 * No cloud, no Google, no Next browser rendering. Never imported by the App. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {createHash} from 'node:crypto';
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
 for(const name of ['01_ai_connect','02_ai_confirmations','03_ai_drafts','04_ai_create','05_ai_expense']) sql(s.DB_URL,await readFile(new URL(`../../supabase/production/ai/${name}.sql`,import.meta.url),'utf8'));
 assert.equal(sql(s.DB_URL,'select enabled from app_import.state;', {readonly:true}).trim(),'f');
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
 const check=async(label,run)=>{try {const r=await run();pass(label);return r;}catch {console.log('FAIL '+label);throw Error('DEMO_STEP_FAILED');}};
 const getJson=async(path,init)=>{const r=await fetch(origin+path,{redirect:'error',...init});assert.equal(r.status,200);return r.json();};
 const appHeaders={authorization:'Bearer '+owner.session.access_token,origin,'content-type':'application/json'};
 try {
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(3200,'127.0.0.1',resolve);});
  pass('test-only loopback route harness; real local Supabase Auth');
  // PostgREST cache reload is asynchronous; do not alter the authenticated 8 s timeout.
  let ready=false;for(let i=0;i<40;i++){const r=await fetch(origin+'/api/ai/connect/connections',{headers:appHeaders});if(r.ok){ready=true;break;}await new Promise(resolveWait=>setTimeout(resolveWait,250));}assert.ok(ready);
  const meta=await getJson('/.well-known/oauth-authorization-server');assert.equal(meta.issuer,origin);assert.deepEqual(meta.trip_record_proposals_supported,['create_trip','add_flight','add_lodging','add_expense']);
  const connect=async(label,headers,mode,scopes,tripIds=[])=>{
   const registered=await fetch(origin+'/oauth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_name:label,redirect_uris:[callback]})});assert.equal(registered.status,201);const client=await registered.json();
   const verifier=randomBytes(32).toString('base64url');
   const query=new URLSearchParams({client_id:client.client_id,redirect_uri:callback,response_type:'code',code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',state:'synthetic-state',scope:scopes.join(' '),resource:origin+'/api/mcp'});
   await getJson('/oauth/authorize?'+query,{headers});
   const consent=await getJson('/api/ai/connect/consent',{method:'POST',headers,body:JSON.stringify({query:query.toString(),tripIds,operations:scopes,grantMode:mode,excludedTripIds:[]})});
   const redirect=new URL(consent.redirect);assert.equal(redirect.origin,origin);assert.equal(redirect.searchParams.get('state'),'synthetic-state');
   const tokens=await getJson('/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:client.client_id,resource:origin+'/api/mcp',redirect_uri:callback,code:redirect.searchParams.get('code'),code_verifier:verifier})});
   assert.equal(tokens.scope,scopes.join(' '));return {client,tokens};
  };
  const auto=await check('DCR -> authorize preview -> accessible + future consent -> token',()=>connect('合成自動納入',appHeaders,'accessible',['list_trips','get_itinerary','create_trip','add_flight','add_lodging']));
  const explicit=await check('second client: explicit-trip consent -> token',()=>connect('合成指定旅程',appHeaders,'trips',['list_trips'],[fixture.trip]));
  const call=async(c,operation,input={})=>getJson('/api/ai/v1/operations',{method:'POST',headers:{authorization:'Bearer '+c.tokens.access_token,'content-type':'application/json'},body:JSON.stringify({operation,input})});
  const flight=(flightNumber,departure,arrival)=>({flightNumber,departure,arrival,status:'tentative'});
  const input={requestId:'synthetic-create-demo',name:'合成五日旅行',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Seoul',currency:'KRW',travelers:4,flights:[flight('ZZ101',{airport:'TPE',date:'2035-01-16',time:'09:00',timezone:'Asia/Taipei'},{airport:'CJU',date:'2035-01-16',time:'12:00',timezone:'Asia/Seoul'}),flight('ZZ202',{airport:'CJU',date:'2035-01-20',time:'19:00',timezone:'Asia/Seoul'},{airport:'TPE',date:'2035-01-20',time:'21:00',timezone:'Asia/Taipei'})],lodgings:[{name:'合成住宿',checkIn:'2035-01-16',checkOut:'2035-01-20',timezone:'Asia/Seoul',status:'tentative'}]};
  const proposed=await check('create_trip: pending only; 2 flights + tentative 4-night lodging',async()=>{const p=await call(auto,'create_trip',input);assert.equal(p.ok,true);assert.equal(p.data.status,'pending');return p;});
  const id=proposed.data.authorizationId;
  assert.equal(proposed.data.confirmationUrl,origin+'/ai-confirm/'+id);
  const receipt=await check('App confirm API as user with chosen group; one trip transaction',async()=>{
   const preview=await getJson('/api/ai/connect/proposals/'+id,{headers:appHeaders});assert.ok(preview.groups.some(g=>g.id===fixture.group));
   const applied=await getJson('/api/ai/connect/proposals/'+id,{method:'POST',headers:appHeaders,body:JSON.stringify({hash:preview.hash,version:preview.version,groupId:fixture.group})});assert.ok(applied.result.tripId);assert.equal(applied.result.createdIds.length,6);return applied.result;
  });
  const tripId=receipt.tripId;
  await check('list_trips: auto-include sees new trip; explicit client does not',async()=>{assert.ok((await call(auto,'list_trips')).data.items.some(t=>t.id===tripId));assert.ok(!(await call(explicit,'list_trips')).data.items.some(t=>t.id===tripId));});
  await check('get_itinerary: Day 1 + Day 5 local flight times and IANA timezones',async()=>{
   for(const day of [1,5]) {const itinerary=await call(auto,'get_itinerary',{tripId,day});assert.equal(itinerary.ok,true);const f=itinerary.data.fixed.find(f=>f.type==='flight');assert.ok(f);assert.equal(f.startTimezone,day===1?'Asia/Taipei':'Asia/Seoul');assert.equal(f.endTimezone,day===1?'Asia/Seoul':'Asia/Taipei');assert.ok(f.startLocal.includes(day===1?'09:00':'19:00'));assert.ok(f.endLocal.includes(day===1?'12:00':'21:00'));}
  });
  await check('4 nights tentative; travelers did not become members; zero expenses',async()=>{
   const stats=JSON.parse(sql(s.DB_URL,`select jsonb_build_object('members',(select count(*) from trip_participants where trip_id=${q(tripId)}),'expenses',(select count(*) from trip_expenses where trip_id=${q(tripId)}),'nights',(select check_out_local::date-check_in_local::date from lodging_stays where trip_id=${q(tripId)}),'tentative',(select count(*) from wallet_items where trip_id=${q(tripId)} and reservation_status='draft'));`,{readonly:true}));assert.deepEqual(stats,{members:1,expenses:0,nights:4,tentative:3});
  });
  await check('same requestId/content replays proposal and receipt; changed content refused',async()=>{
   const replay=await call(auto,'create_trip',input);assert.equal(replay.data.authorizationId,id);assert.deepEqual(replay.data.receipt,receipt);
   const conflict=await fetch(origin+'/api/ai/v1/operations',{method:'POST',headers:{authorization:'Bearer '+auto.tokens.access_token,'content-type':'application/json'},body:JSON.stringify({operation:'create_trip',input:{...input,name:'合成不同內容'}})});assert.equal(conflict.status,403);assert.equal((await conflict.json()).error.code,'IDEMPOTENCY_CONTENT_CONFLICT');
  });
  await check('refresh token cannot widen consented scopes',async()=>{
   const r=await fetch(origin+'/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:explicit.client.client_id,resource:origin+'/api/mcp',refresh_token:explicit.tokens.refresh_token,scope:'list_trips create_trip'})});assert.equal(r.status,400);assert.equal((await r.json()).error,'invalid_scope');
  });
  await check('revoke auto-include client; explicit client still works',async()=>{
   const connections=await getJson('/api/ai/connect/connections',{headers:appHeaders});const grant=connections.items.find(c=>c.client==='合成自動納入');assert.ok(grant);
   await getJson('/api/ai/connect/connections',{method:'POST',headers:appHeaders,body:JSON.stringify({grantId:grant.id})});
   const r=await fetch(origin+'/api/ai/v1/operations',{method:'POST',headers:{authorization:'Bearer '+auto.tokens.access_token,'content-type':'application/json'},body:JSON.stringify({operation:'list_trips',input:{}})});assert.equal(r.status,401);assert.equal((await call(explicit,'list_trips')).ok,true);
  });
  await check('zero-trip second real Auth user can consent create_trip and list_trips = []',async()=>{
   const zero=await resumeActor(s,fixture.actors[3]);const headers={authorization:'Bearer '+zero.session.access_token,origin,'content-type':'application/json'};
   const c=await connect('合成零旅程',headers,'accessible',['list_trips','create_trip']);assert.deepEqual((await call(c,'list_trips')).data.items,[]);
  });
  assert.equal(sql(s.DB_URL,'select enabled from app_import.state;', {readonly:true}).trim(),'f');
  pass('AI Import remains disabled');
 } finally {
  await new Promise(r=>server.close(r));
  await http.closeOAuthStore();await (await import('../../lib/ai-connect/configured.ts')).closeProductionResolver();
  sql(s.DB_URL,'revoke ai_connect_broker from ai_connect_launch_probe;drop role ai_connect_launch_probe;');
 }
}
main().catch(()=>{console.log('FAIL CREATE_DEMO_LOCAL_ONLY (no credentials printed)');process.exitCode=1;});
