/** Coordinator ONLY: new disposable p, same deployment handlers over loopback HTTP.
 * No cloud, no Google, no Next browser rendering. Never imported by the App. */
import assert from 'node:assert/strict';
import {sanitizeDemoError} from './demo-errors.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import {createHash} from 'node:crypto';
import {perfTarget} from '../local/perf-sql.mjs';
import {guard,sql} from '../local/common.mjs';
import {literal as q} from '../local/verify-support.mjs';
import {seedReal,loadReal,exactApi,authReady} from '../ai-ops/real.mjs';
import {resumeActor} from '../import/real-fixture.mjs';
let step='guard disposable p';
const secrets=new Set();
const pass=label=>console.log('PASS '+label);
const check=async(label,run)=>{step=label;const r=await run();pass(label);return r;};
async function main() {
 process.env.LOCAL_DEBUG='0';guard();assert.deepEqual(process.argv.slice(2),['--layer','p']);
 assert.notEqual(process.env.NODE_ENV,'production');
 const s=perfTarget();for(const secret of [s.DB_URL,s.ANON_KEY,s.JWT_SECRET]) if(secret) secrets.add(secret);exactApi(s);await authReady(s);
 // Refuse pre-existing experiment/production AI objects. This command owns only a new p.
 assert.equal(sql(s.DB_URL,"select to_regnamespace('ai_connect') is null and to_regnamespace('ai_ops_p4b2') is null and to_regnamespace('ai_ops_p4b3') is null;",{readonly:true}).trim(),'t');
 step='seed fresh p and disable AI Import before SQL 01–05';
 await seedReal();const fixture=loadReal(s);
 sql(s.DB_URL,'update app_import.state set enabled=false;');
 assert.equal(sql(s.DB_URL,'select enabled from app_import.state;', {readonly:true}).trim(),'f');
 pass('AI Import disabled before SQL 01–05');
 step='install SQL 01–05 with AI Import disabled';
 for(const name of ['01_ai_connect','02_ai_confirmations','03_ai_drafts','04_ai_create','05_ai_expense']) sql(s.DB_URL,await readFile(new URL(`../../supabase/production/ai/${name}.sql`,import.meta.url),'utf8'));
 assert.equal(sql(s.DB_URL,'select enabled from app_import.state;', {readonly:true}).trim(),'f');
 pass(step);
 step='resume real local Auth owner';
 const owner=await resumeActor(s,fixture.actors[0]);secrets.add(owner.session.access_token);
 const password=randomBytes(32).toString('base64url'),brokerUrl=new URL(s.DB_URL);
 secrets.add(password);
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
 const getJson=async(path,init)=>{const r=await fetch(origin+path,{redirect:'error',...init});assert.equal(r.status,200,`HTTP ${r.status} at ${new URL(origin+path).pathname}`);return r.json();};
 const appHeaders={authorization:'Bearer '+owner.session.access_token,origin,'content-type':'application/json'};
 try {
  step='start loopback harness';
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(3200,'127.0.0.1',resolve);});
  pass('test-only loopback route harness; real local Supabase Auth');
  // PostgREST cache reload is asynchronous; do not alter the authenticated 8 s timeout.
  step='PostgREST cache ready and discovery capabilities';
  let ready=false;for(let i=0;i<40;i++){const r=await fetch(origin+'/api/ai/connect/connections',{headers:appHeaders});if(r.ok){ready=true;break;}await new Promise(resolveWait=>setTimeout(resolveWait,250));}assert.ok(ready);
  const meta=await getJson('/.well-known/oauth-authorization-server');assert.equal(meta.issuer,origin);assert.deepEqual(meta.trip_record_proposals_supported,['create_trip','add_flight','add_lodging','add_expense']);
  pass(step);
  const connect=async(label,headers,mode,scopes,tripIds=[])=>{
   const registered=await fetch(origin+'/oauth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_name:label,redirect_uris:[callback]})});assert.equal(registered.status,201);const client=await registered.json();
   const verifier=randomBytes(32).toString('base64url');
   secrets.add(verifier);
   const query=new URLSearchParams({client_id:client.client_id,redirect_uri:callback,response_type:'code',code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',state:'synthetic-state',scope:scopes.join(' '),resource:origin+'/api/mcp'});
   await getJson('/oauth/authorize?'+query,{headers});
   const consent=await getJson('/api/ai/connect/consent',{method:'POST',headers,body:JSON.stringify({query:query.toString(),tripIds,operations:scopes,grantMode:mode,excludedTripIds:[]})});
   const redirect=new URL(consent.redirect);assert.equal(redirect.origin,origin);assert.equal(redirect.searchParams.get('state'),'synthetic-state');
   secrets.add(redirect.searchParams.get('code'));
   const tokens=await getJson('/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:client.client_id,resource:origin+'/api/mcp',redirect_uri:callback,code:redirect.searchParams.get('code'),code_verifier:verifier})});
   for(const secret of [tokens.access_token,tokens.refresh_token]) if(secret) secrets.add(secret);
   assert.equal(tokens.scope,scopes.join(' '));return {client,tokens};
  };
  const auto=await check('DCR -> authorize preview -> accessible + future consent -> token',()=>connect('合成自動納入',appHeaders,'accessible',['list_trips','get_itinerary','create_trip','add_flight','add_lodging','add_expense']));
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
  const previewFor=proposalId=>getJson('/api/ai/connect/proposals/'+proposalId,{headers:appHeaders});
  const confirmPreview=(p,extra={})=>getJson('/api/ai/connect/proposals/'+p.id,{method:'POST',headers:appHeaders,body:JSON.stringify({hash:p.hash,version:p.version,...extra})});
  const refused=async(path,headers,body,status=403)=>{const r=await fetch(origin+path,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{})});assert.equal(r.status,status);};
  await check('partial authorization: nested flights and lodging require their own scopes',async()=>{
   const partial=await connect('合成部分授權',appHeaders,'accessible',['create_trip']);
   await refused('/api/ai/v1/operations',{authorization:'Bearer '+partial.tokens.access_token,'content-type':'application/json'},{operation:'create_trip',input:{...input,requestId:'partial-flight'}});
   await refused('/api/ai/v1/operations',{authorization:'Bearer '+partial.tokens.access_token,'content-type':'application/json'},{operation:'create_trip',input:{...input,requestId:'partial-lodging',flights:undefined}});
  });
  await check('cross-account proposal read and confirm refused',async()=>{
   const other=await resumeActor(s,fixture.actors[3]);secrets.add(other.session.access_token);const headers={...appHeaders,authorization:'Bearer '+other.session.access_token};
   await refused('/api/ai/connect/proposals/'+id,headers);
   const p=await previewFor(id);await refused('/api/ai/connect/proposals/'+id,headers,{hash:p.hash,version:p.version,groupId:fixture.group});
  });
  await check('changed group choice; concurrent App confirms return one trip and receipt',async()=>{
   const group=randomUUID();sql(s.DB_URL,`insert into groups(id,name) values(${q(group)},'合成個人群組');insert into group_members(group_id,member_id,role) values(${q(group)},${q(fixture.actors[0].member)},'member');`);
   const pending=await call(auto,'create_trip',{...input,requestId:'concurrent-group-choice',name:'合成改選群組'});const p=await previewFor(pending.data.authorizationId);
   assert.ok(p.groups.some(g=>g.id===fixture.group));assert.ok(p.groups.some(g=>g.id===group && g.personal));
   await refused('/api/ai/connect/proposals/'+p.id,appHeaders,{hash:'changed',version:p.version,groupId:group});
   await refused('/api/ai/connect/proposals/'+p.id,appHeaders,{hash:p.hash,version:p.version,groupId:randomUUID()});
   const [a,b]=await Promise.all([confirmPreview(p,{groupId:group}),confirmPreview(p,{groupId:group})]);assert.deepEqual(a.result,b.result);
   const rows=JSON.parse(sql(s.DB_URL,`select jsonb_build_object('count',(select count(*) from trips where name='合成改選群組'),'group',(select group_id from trips where id=${q(a.result.tripId)}));`,{readonly:true}));assert.deepEqual(rows,{count:1,group});
  });
  await check('list_trips: auto-include sees new trip; explicit client does not',async()=>{assert.ok((await call(auto,'list_trips')).data.items.some(t=>t.id===tripId));assert.ok(!(await call(explicit,'list_trips')).data.items.some(t=>t.id===tripId));});
  await check('get_itinerary: Day 1 + Day 5 local flight times and IANA timezones',async()=>{
   for(const day of [1,5]) {const itinerary=await call(auto,'get_itinerary',{tripId,day});assert.equal(itinerary.ok,true);const f=itinerary.data.fixed.find(item=>item.type==='flight');assert.ok(f);assert.equal(f.startTimezone,day===1?'Asia/Taipei':'Asia/Seoul');assert.equal(f.endTimezone,day===1?'Asia/Seoul':'Asia/Taipei');assert.ok(f.startLocal.includes(day===1?'09:00':'19:00'));assert.ok(f.endLocal.includes(day===1?'12:00':'21:00'));}
  });
  await check('4 nights tentative; travelers did not become members; zero expenses',async()=>{
   const stats=JSON.parse(sql(s.DB_URL,`select jsonb_build_object('members',(select count(*) from trip_participants where trip_id=${q(tripId)}),'expenses',(select count(*) from trip_expenses where trip_id=${q(tripId)}),'nights',(select check_out_local::date-check_in_local::date from lodging_stays where trip_id=${q(tripId)}),'tentative',(select count(*) from wallet_items where trip_id=${q(tripId)} and reservation_status='draft'));`,{readonly:true}));assert.deepEqual(stats,{members:1,expenses:0,nights:4,tentative:3});
  });
  await check('same requestId/content replays proposal and receipt; changed content refused',async()=>{
   const replay=await call(auto,'create_trip',input);assert.equal(replay.data.authorizationId,id);assert.deepEqual(replay.data.receipt,receipt);
   const conflict=await fetch(origin+'/api/ai/v1/operations',{method:'POST',headers:{authorization:'Bearer '+auto.tokens.access_token,'content-type':'application/json'},body:JSON.stringify({operation:'create_trip',input:{...input,name:'合成不同內容'}})});assert.equal(conflict.status,403);assert.equal((await conflict.json()).error.code,'IDEMPOTENCY_CONTENT_CONFLICT');
  });
  for(const [operation,payload,table] of [
   ['add_flight',{flight:flight('ZZ303',{airport:'TPE',date:'2035-01-17',time:'09:00',timezone:'Asia/Taipei'},{airport:'CJU',date:'2035-01-17',time:'12:00',timezone:'Asia/Seoul'})},'flight_segments'],
   ['add_lodging',{lodging:{...input.lodgings[0],name:'合成追加住宿'}},'lodging_stays'],
   ['add_expense',{expense:{name:'合成午餐',amount:1234,currency:'KRW',date:'2035-01-17'}},'trip_expenses']
  ]) await check(operation+': Import disabled; pending, App confirm, exact replay, one write',async()=>{
   const count=()=>Number(sql(s.DB_URL,`select count(*) from ${table} where trip_id=${q(tripId)};`,{readonly:true}).trim());const before=count();
   const operationInput={scope:{tripId,requestId:'standalone-'+operation},...payload};const pending=await call(auto,operation,operationInput);assert.equal(pending.data.status,'pending');assert.equal(count(),before);
   const p=await previewFor(pending.data.authorizationId);let extra={};
   if(operation==='add_expense') {
    await refused('/api/ai/connect/proposals/'+p.id,appHeaders,{hash:p.hash,version:p.version});
    assert.ok(p.members.length);const payer=p.members[0].name;extra={expenseConfirmation:{payer,splits:{[payer]:1234}}};
   }
   const a=await confirmPreview(p,extra),b=await confirmPreview(p,extra);assert.deepEqual(a.result,b.result);assert.equal(count(),before+1);
   const replay=await call(auto,operation,operationInput);assert.equal(replay.data.authorizationId,p.id);assert.deepEqual(replay.data.receipt,a.result);
   if(operation==='add_expense') {const expense=JSON.parse(sql(s.DB_URL,`select jsonb_build_object('amount',amount,'date',expense_date,'splits',split_details) from trip_expenses where id=${q(a.result.createdIds[0])};`,{readonly:true}));assert.deepEqual(expense,{amount:1234,date:'2035-01-17',splits:extra.expenseConfirmation.splits});}
   assert.equal(sql(s.DB_URL,'select enabled from app_import.state;', {readonly:true}).trim(),'f');
  });
  let revokedProposal;
  await check('prepare pending proposal before revocation',async()=>{revokedProposal=(await call(auto,'create_trip',{...input,requestId:'revoke-pending'})).data.authorizationId;});
  await check('refresh token cannot widen consented scopes',async()=>{
   const r=await fetch(origin+'/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:explicit.client.client_id,resource:origin+'/api/mcp',refresh_token:explicit.tokens.refresh_token,scope:'list_trips create_trip'})});assert.equal(r.status,400);assert.equal((await r.json()).error,'invalid_scope');
  });
  await check('revoke auto-include client; explicit client still works',async()=>{
   const connections=await getJson('/api/ai/connect/connections',{headers:appHeaders});const grant=connections.items.find(c=>c.client==='合成自動納入');assert.ok(grant);
   await getJson('/api/ai/connect/connections',{method:'POST',headers:appHeaders,body:JSON.stringify({grantId:grant.id})});
   const r=await fetch(origin+'/api/ai/v1/operations',{method:'POST',headers:{authorization:'Bearer '+auto.tokens.access_token,'content-type':'application/json'},body:JSON.stringify({operation:'list_trips',input:{}})});assert.equal(r.status,401);assert.equal((await call(explicit,'list_trips')).ok,true);
  });
  await check('revoked connection cannot read or confirm its pending proposal',async()=>{
   await refused('/api/ai/connect/proposals/'+revokedProposal,appHeaders);
   await refused('/api/ai/connect/proposals/'+revokedProposal,appHeaders,{hash:'unused',version:1,groupId:fixture.group});
  });
  await check('zero-trip second real Auth user can consent create_trip and list_trips = []',async()=>{
   const zero=await resumeActor(s,fixture.actors[3]);secrets.add(zero.session.access_token);const headers={authorization:'Bearer '+zero.session.access_token,origin,'content-type':'application/json'};
   const c=await connect('合成零旅程',headers,'accessible',['list_trips','create_trip']);assert.deepEqual((await call(c,'list_trips')).data.items,[]);
  });
  step='AI Import remains disabled';
  assert.equal(sql(s.DB_URL,'select enabled from app_import.state;', {readonly:true}).trim(),'f');
  pass('AI Import remains disabled');
 } finally {
  const failedStep=step;step='close harness and remove disposable broker';
  try {
  await new Promise(r=>server.close(r));
  await http.closeOAuthStore();await (await import('../../lib/ai-connect/configured.ts')).closeProductionResolver();
  sql(s.DB_URL,'revoke ai_connect_broker from ai_connect_launch_probe;drop role ai_connect_launch_probe;');
  pass(step);step=failedStep;
  } catch(error) {throw new Error('Cleanup failed: '+sanitizeDemoError(error,secrets));}
 }
}
main().catch(error=>{console.log(`FAIL ${step}: ${sanitizeDemoError(error,secrets)}`);process.exitCode=1;});
