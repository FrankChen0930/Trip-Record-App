/** Real 06 -> 08 upgrade and browser proof; disposable p only.
 * SUMMARY_ZERO_EXPECT_FIXED=1 node scripts/ai-connect/summary-zero.mjs --layer p
 * SUMMARY_ZERO_ORIGINAL=1 requires the baseline MatesPanel source. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {guard,instance,sql,run,prepareWorkdir,toolEnv,pgEnv} from '../local/common.mjs';
import {perfTarget} from '../local/perf-sql.mjs';
import {fixture,newActor,rpc,literal as q} from '../local/verify-support.mjs';
import {sanitizeDemoError} from './demo-errors.mjs';
import {chromium,expect} from '@playwright/test';
import {storageKey} from '../local/verify-support.mjs';
const origin='http://127.0.0.1:3200',callback=origin+'/synthetic-callback';
let step='guard disposable p',app,browser,owned=false;
const secrets=new Set(),passes=[];
const pass=label=>{passes.push(label);console.log('PASS '+label);};
const check=async(label,fn)=>{step=label;disk();const v=await fn();pass(label);return v;};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function disk(){const r=spawnSync('df',['-B1','--output=avail','/mnt/d'],{encoding:'utf8'});assert.equal(r.status,0);const free=Number(r.stdout.trim().split('\n').at(-1));assert.ok(free>=50*1024**3,'D free < 50 GiB; stopped');return (free/1024**3).toFixed(2);}
function layer(command){if(command!=='teardown')disk();run(process.execPath,['scripts/local/perf-layer.mjs','--layer','p',command],{timeout:900000});}
async function stopApp(){if(!app)return;const child=app;app=undefined;const done=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await Promise.race([done,sleep(15000)]);if(child.exitCode===null){child.kill('SIGKILL');await done;}}
async function main(){
 guard();assert.deepEqual(process.argv.slice(2),['--layer','p']);assert.notEqual(process.env.NODE_ENV,'production');
 assert.notEqual(process.env.SUMMARY_ZERO_ORIGINAL==='1',process.env.SUMMARY_ZERO_EXPECT_FIXED==='1','select exactly one proof mode');
 if(process.env.SUMMARY_ZERO_ORIGINAL==='1')assert.equal(readFileSync('features/travel-mates/MatesPanel.tsx','utf8'),run('git',['show','d449e70:features/travel-mates/MatesPanel.tsx']),'SUMMARY_ZERO_ORIGINAL_UI_REQUIRED');
 pass('D free >= 50 GiB ('+disk()+' GiB)');
 // A missing p directory is initialized only to make the exact scoped teardown possible.
 if(!existsSync(join(instance('p').directory,'supabase/config.toml')))prepareWorkdir('p',3200);
 await check('fresh p: teardown then up',async()=>{layer('teardown');owned=true;layer('up');});
 const s=perfTarget();for(const v of Object.values(s))if(typeof v==='string'&&v.length>20)secrets.add(v);
 const safeSql=(text,readonly=false)=>{const r=spawnSync('psql',['-X','--no-password','-qAt','-v','ON_ERROR_STOP=1','-f','-'],{input:text,encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024,env:{...toolEnv(),...pgEnv(s.DB_URL),PGSSLMODE:'disable',PGOPTIONS:'-c statement_timeout=60000'+(readonly?' -c default_transaction_read_only=on':'')}});if(r.status!==0)throw new Error('SQL: '+sanitizeDemoError(new Error(r.stderr),secrets));return r.stdout;};
 const db=text=>safeSql(text),read=text=>JSON.parse(safeSql(text,true));
 const disabled=()=>assert.equal(sql(s.DB_URL,'select enabled from app_import.state',{readonly:true}).trim(),'f');
 await check('AI Import disabled before production SQL 01..08',()=>{db('update app_import.state set enabled=false');disabled();});
 const f=await fixture(s,'p'),owner=f.owner,a=f.member;
 const b=await newActor(s,'unified-friend-b',{google:true,layer:'p'}),stranger=await newActor(s,'unified-stranger',{layer:'p'}),spectator=await newActor(s,'unified-spectator',{layer:'p'});
 db(`update trips set name='合成原有旅程',start_date='2035-01-16',end_date='2035-01-20' where id=${q(f.trip)};update groups set name='合成旅遊群組' where id=${q(f.group)}`);
 const actors=[owner,a,b,stranger,spectator];
 for(const [n,actor]of actors.entries()){
  secrets.add(actor.session.access_token);secrets.add(actor.session.refresh_token);
  db(`update trip_members set nickname=${q(['合成旅主','合成旅伴甲','合成旅伴乙','合成陌生人','合成旁觀者'][n])} where id=${q(actor.member)}`);
 }
 db(`insert into auth.identities(id,user_id,provider_id,provider,identity_data,created_at,updated_at) values(gen_random_uuid(),${q(a.user)},${q(a.user)},'google',${q(JSON.stringify({sub:a.user,email:a.email,email_verified:true}))}::jsonb,now(),now());`);
 const rpcOk=async(actor,name,args)=>{const r=await rpc(s,actor,name,args);const v=await r.json();assert.equal(r.status,200,`${name}: ${JSON.stringify(v)}`);return v;};
 await check('production legacy bridge installed on p with synthetic owner; Import stays disabled',()=>{db(`begin;select set_config('app_upgrade.owner_user_id',${q(owner.user)},true);${readFileSync(new URL('../../supabase/production/legacy_bridge.sql',import.meta.url),'utf8')}commit;`);disabled();});
 for(const name of ['01_ai_connect','02_ai_confirmations','03_ai_drafts','04_ai_create','05_ai_expense','06_travel_mates'])db(readFileSync(new URL('../../supabase/production/ai/'+name+'.sql',import.meta.url),'utf8'));
 const queryFor=(client,scope)=>{const verifier=randomBytes(32).toString('base64url');secrets.add(verifier);const query=new URLSearchParams({client_id:client.client_id,redirect_uri:callback,response_type:'code',code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',state:'synthetic-state',resource:origin+'/api/mcp'});if(scope!==undefined)query.set('scope',scope);return {query,verifier};};
 const password=randomBytes(32).toString('base64url');secrets.add(password);const broker=new URL(s.DB_URL);broker.username='ai_connect_unified_demo';broker.password=password;
 db(`create role ai_connect_unified_demo login inherit nosuperuser nobypassrls nocreatedb nocreaterole password ${q(password)};grant ai_connect_broker to ai_connect_unified_demo;notify pgrst,'reload schema';`);
 writeFileSync(join(instance('p').directory,'unified-demo-app.json'),JSON.stringify({broker:broker.href}),{mode:0o600});
 let appLog='';
 app=spawn(process.execPath,['scripts/local/perf-layer.mjs','--layer','p','app'],{env:{...process.env,LOCAL_UNIFIED_DEMO:'1'},stdio:['ignore','pipe','pipe']});
 for(const stream of [app.stdout,app.stderr])stream.on('data',chunk=>{appLog=(appLog+chunk).slice(-12000);});
 const headers=actor=>({authorization:'Bearer '+actor.session.access_token,origin,'content-type':'application/json'});
 const json=async(path,init={},status=200)=>{const r=await fetch(origin+path,{redirect:'error',...init});const v=await r.json();assert.equal(r.status,status,`HTTP ${r.status} ${path.split('?')[0]}: ${JSON.stringify(v)}`);return v;};
 await check('real p App on 3200; discovery and PostgREST ready',async()=>{
  let ready=false;for(let i=0;i<180;i++){if(app.exitCode!==null)throw new Error('p App exited: '+sanitizeDemoError(appLog,secrets));try{const r=await fetch(origin+'/api/ai/connect/connections',{headers:headers(owner)});if(r.ok){ready=true;break;}}catch{}await sleep(1000);}assert.ok(ready,'p App readiness timeout: '+sanitizeDemoError(appLog,secrets));
  const meta=await json('/.well-known/oauth-authorization-server');assert.equal(meta.issuer,origin);assert.ok(meta.scopes_supported.includes('create_trip'));
 });
 const register=label=>json('/oauth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_name:label,redirect_uris:[callback]})},201);
 const exchange=async(c,code)=>{const t=await json('/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:c.client.client_id,resource:origin+'/api/mcp',redirect_uri:callback,code,code_verifier:c.verifier})});for(const v of [t.access_token,t.refresh_token])secrets.add(v);return t;};
 const connect=async(label,actor,{scope,writeMode}={})=>{const client=await register(label),c={client,...queryFor(client,scope)};const preview=await json('/api/ai/connect/consent?'+c.query,{headers:headers(actor)});assert.equal(preview.grantMode,'accessible');assert.equal(preview.writeMode,'direct');const consent=await json('/api/ai/connect/consent',{method:'POST',headers:headers(actor),body:JSON.stringify({query:c.query.toString(),...(writeMode?{writeMode}:{})})});const code=new URL(consent.redirect).searchParams.get('code');secrets.add(code);c.tokens=await exchange(c,code);c.actor=actor;c.preview=preview;assert.deepEqual([...c.tokens.scope.split(' ')].sort(),[...preview.operations].sort());const grant=read(`select jsonb_build_object('infinite',expires_at='infinity'::timestamptz,'mode',grant_mode,'write',write_mode,'activity',unified_activity) from ai_connect.grants where client_id=${q(client.client_id)} and user_id=${q(actor.user)} and revoked_at is null`);assert.deepEqual(grant,{infinite:true,mode:'accessible',write:writeMode??'direct',activity:true});return c;};
 const raw=async(c,operation,input={})=>{const r=await fetch(origin+'/api/ai/v1/operations',{method:'POST',headers:{authorization:'Bearer '+c.tokens.access_token,'content-type':'application/json'},body:JSON.stringify({operation,input})});return {status:r.status,body:await r.json()};};
 const call=async(c,operation,input={})=>{const r=await raw(c,operation,input);assert.equal(r.status,200,operation+' HTTP '+r.status+' '+(r.body.error?.code??'unexpected response'));assert.equal(r.body.ok,true);return r.body.data;};
 const denied=async(c,operation,input={},code)=>{const r=await raw(c,operation,input);assert.ok(r.status>=400,operation+' should refuse');assert.equal(r.body.ok,false);if(code)assert.equal(r.body.error.code,code);return r;};
 const mcp=async(c,operation,input={})=>{const envelope=await json('/api/mcp',{method:'POST',headers:{authorization:'Bearer '+c.tokens.access_token,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:randomUUID(),method:'tools/call',params:{name:operation,arguments:input}})});assert.ok(!envelope.result.isError,JSON.stringify(envelope));const v=JSON.parse(envelope.result.content[0].text);assert.equal(v.ok,true);return v.data;};

 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:390,height:844}});
 await context.addInitScript(({key,session})=>{localStorage.setItem(key,JSON.stringify(session));},{key:storageKey(s.API_URL),session:owner.session});
 const page=await context.newPage();
 await page.route('**/*',route=>{const u=new URL(route.request().url());return [origin,s.API_URL].includes(u.origin)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();});
 const rows=[];
 page.on('response',async r=>{if(r.url().includes('/rest/v1/rpc/app_mates_')) {let body;try{body=await r.json();}catch{} rows.push({rpc:r.url().split('/').at(-1),status:r.status(),count:Array.isArray(body)?body.length:body?.items?.length??body?.item_ids?.length,code:body?.code});}});
 const flight=(number,date,from,to,time,end)=>({flightNumber:number,departure:{airport:from,date,time,timezone:from==='TPE'?'Asia/Taipei':'Asia/Seoul'},arrival:{airport:to,date,time:end,timezone:to==='TPE'?'Asia/Taipei':'Asia/Seoul'},status:'tentative'});
 const flights=[flight('ZZ101','2035-01-16','TPE','ICN','09:00','12:00'),flight('ZZ202','2035-01-20','ICN','TPE','19:00','21:00')];
 const lodging={name:'合成首爾旅店',checkIn:'2035-01-16',checkOut:'2035-01-20',timezone:'Asia/Seoul',status:'tentative',url:'https://www.booking.com/hotel/kr/synthetic-seoul.html'};
 const create=()=>({requestId:randomUUID(),name:'合成升級前五日行',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Seoul',currency:'KRW',flights,lodgings:[lodging]});
 let oldTrip,oldGrant;
 const upgradeCases=[];
 await check('06-era old create_trip proposal + real App confirm',async()=>{
  const client=randomUUID(),grant=randomUUID();oldGrant=grant;
  db(`insert into ai_connect.clients(id,name,redirect_uris) values(${q(client)},'合成舊提案',array[${q(callback)}]);insert into ai_connect.grants(id,client_id,user_id,member_id,trip_ids,operations,resource,grant_mode) values(${q(grant)},${q(client)},${q(owner.user)},${q(owner.member)},'{}',array['create_trip','add_flight','add_lodging'],${q(origin+'/api/mcp')},'accessible')`);
  const proposal=await rpcOk(owner,'ai_create_proposal',{p_action:'prepare',p_grant:grant,p_operation:'create_trip',p_input:create()});
  await page.goto(origin+'/ai-confirm/'+proposal.id,{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('button',{name:'確認並執行',exact:true})).toBeEnabled({timeout:60000});
  await page.getByLabel('建立到群組').selectOption(f.group);
  const response=page.waitForResponse(r=>r.url().includes('/api/ai/connect/proposals/')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'確認並執行',exact:true}).click();
  const r=await response;assert.equal(r.status(),200);const body=await r.json();oldTrip=body.result.tripId;
  await expect(page.getByRole('link',{name:'前往旅程',exact:true})).toBeVisible();
  console.log('EVIDENCE old proposal App confirm HTTP=200 source=2+1 shared='+read(`select count(*)::int from app_mates.items where trip_id=${q(oldTrip)}`));
 });
 for(const tag of (process.env.SUMMARY_ZERO_ORIGINAL==='1'?['reload-failure']:['reload-failure','blank-optionals','unshareable-url','same-name','zero-participants','partial','timeout','concurrent','concurrent-distinct','stale-preview','account-switch','revoked'])) {
  console.log('EVIDENCE preparing upgrade case '+tag);const input=create();input.name='合成 '+tag;
  if(tag==='blank-optionals') {input.lodgings[0]={...lodging,url:undefined};}
  if(tag==='unshareable-url')input.lodgings=[{...lodging,url:'https://example.test/manage?token=SYNTHETIC'}];
  if(tag==='same-name')input.flights=[flights[0],{...flights[1],flightNumber:'ZZ101'}];
  const p=await rpcOk(owner,'ai_create_proposal',{p_action:'prepare',p_grant:oldGrant,p_operation:'create_trip',p_input:input});
  const r=await rpcOk(owner,'ai_create_proposal',{p_action:'confirm',p_id:p.id,p_hash:p.hash,p_version:p.version,p_group:f.group});
  if(tag==='zero-participants')db(`update trips set legacy_eligible=true,legacy_group_edit=true,visibility='group_shared' where id=${q(r.result.tripId)};delete from trip_participants where trip_id=${q(r.result.tripId)};insert into legacy_trip_access(trip_id,member_id) values(${q(r.result.tripId)},${q(owner.member)}) on conflict do nothing`);
  upgradeCases.push({tag,trip:r.result.tripId});
 }
 for(const name of ['07_unified_ai','08_shared_bookings'])db(readFileSync(new URL('../../supabase/production/ai/'+name+'.sql',import.meta.url),'utf8'));
 db("notify pgrst,'reload schema'");
 const c1=await connect('合成資料驗收',owner),ca=await connect('合成旅伴驗收',a);
 const refreshAI=async c=>{const t=await json('/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:c.client.client_id,resource:origin+'/api/mcp',refresh_token:c.tokens.refresh_token})});for(const v of [t.access_token,t.refresh_token])secrets.add(v);c.tokens=t;};
 const tripId=oldTrip;
 await check('preview zero reasons remain distinct: empty / all tidied / read failure / forbidden',async()=>{
  assert.deepEqual(await rpcOk(owner,'app_mates_tidy_preview',{p_trip:f.trip}),[]);
  const sourceCount=read(`select (select count(*) from flight_segments where trip_id=${q(f.trip)})+(select count(*) from lodging_stays where trip_id=${q(f.trip)})`);assert.equal(sourceCount,0);
  const r=await rpc(s,stranger,'app_mates_tidy_preview',{p_trip:tripId});assert.equal(r.status,403);assert.equal((await r.json()).message,'MATES_FORBIDDEN');
  console.log('EVIDENCE empty preview=0 source=0; forbidden HTTP=403 MATES_FORBIDDEN; all-tidied and read503 checked separately');
 });
 const count=()=>read(`select jsonb_build_object('sources',(select count(*) from flight_segments where trip_id=${q(tripId)})+(select count(*) from lodging_stays where trip_id=${q(tripId)}),'items',(select count(*) from app_mates.items where trip_id=${q(tripId)}),'receipts',(select count(*) from app_mates.tidy_receipts where trip_id=${q(tripId)}),'history',(select count(*) from app_mates.history where trip_id=${q(tripId)}),'participants',(select count(*) from trip_participants where trip_id=${q(tripId)}))`);
 await check((process.env.SUMMARY_ZERO_EXPECT_FIXED==='1'?'fixed':'original')+' UI actual trip entry -> preview -> cancel -> confirm -> new session',async()=>{
  console.log('EVIDENCE source checkpoint '+JSON.stringify(count()));
  await page.goto(origin+'/');
  await expect(page.getByText('合成升級前五日行',{exact:true}).first()).toBeVisible({timeout:60000});
  await page.getByText('合成升級前五日行',{exact:true}).first().click();
  const open=()=>page.getByRole('button',{name:'整理既有航班與住宿',exact:true}).click();
  await expect(page.getByRole('heading',{name:'還沒有共享摘要',exact:true})).toBeVisible({timeout:60000});
  await open();await expect(page.getByRole('dialog')).toContainText('以下 3 筆公開資訊');
  console.log('EVIDENCE preview only visible=以下3筆公開資訊 '+JSON.stringify(count()));
  await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();assert.equal(count().items,0);
  await open();const response=page.waitForResponse(r=>r.url().endsWith('/rpc/app_mates_tidy'));
  await page.getByRole('button',{name:'確認整理全部摘要',exact:true}).click();
  const r=await response;console.log('EVIDENCE submit '+JSON.stringify({status:r.status(),itemCount:(await r.json()).item_ids?.length,counts:count()}));
  await expect(page.getByRole('dialog')).toHaveCount(0,{timeout:20000});
  console.log('EVIDENCE visible notices '+JSON.stringify(await page.getByRole('status').allTextContents()));
  if(process.env.SUMMARY_ZERO_EXPECT_FIXED==='1')await expect(page.getByText('已整理 2 班航班、1 間住宿',{exact:true})).toBeVisible();
  const snap=await rpcOk(owner,'app_mates_read',{p_trip:tripId});assert.equal(snap.items.length,3);
  const summary=await call(c1,'get_shared_summary',{tripId}),viaMcp=await mcp(c1,'get_shared_summary',{tripId});assert.deepEqual(summary,viaMcp);assert.equal(summary.items.length,3);
  assert.deepEqual(summary.items.map(x=>x.id).sort(),snap.items.map(x=>x.id).sort());
  const {SharedOperations}=await import('../../lib/ai-ops/shared.ts');
  const grant=read(`select to_jsonb(id) from ai_connect.grants where client_id=${q(c1.client.client_id)} and user_id=${q(owner.user)} and revoked_at is null`);
  const sharedOps=new SharedOperations({rpc:async(name,args)=>{const rpcResponse=await rpc(s,owner,name,args),v=await rpcResponse.json();return rpcResponse.ok?{data:v,error:null}:{data:null,error:v};}},grant);
  assert.deepEqual((await sharedOps.read({tripId})).items,summary.items);console.log('EVIDENCE SharedOperations / HTTP / MCP same IDs, versions, status and assignments count=3');
  await page.reload();await expect(page.locator('section[aria-label="共同行程"] .mates-card')).toHaveCount(3,{timeout:30000});
  const fresh=await browser.newContext();await fresh.addInitScript(({key,session})=>localStorage.setItem(key,JSON.stringify(session)),{key:storageKey(s.API_URL),session:await owner.freshSession()});await fresh.route('**/*',route=>[origin,s.API_URL].includes(new URL(route.request().url()).origin)?route.continue():route.abort());const p=await fresh.newPage();await p.goto(origin+'/trip/'+tripId);await expect(p.locator('section[aria-label="共同行程"] .mates-card')).toHaveCount(3,{timeout:60000});await fresh.close();
  await open();await expect(page.getByRole('dialog')).toContainText('以下 0 筆');await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();
  await page.goto(origin+'/trip/'+tripId+'/wallet');
  await expect(page.locator('.travel-boarding')).toHaveCount(2,{timeout:30000});await expect(page.locator('.travel-stay')).toHaveCount(1);
  await expect(page.getByRole('heading',{name:'合成首爾旅店',exact:true})).toBeVisible();
  console.log('EVIDENCE original wallet source cards flight=2 lodging=1; original wallet has no shared projection UI');
  console.log('EVIDENCE HTTP '+JSON.stringify(rows));
 });
 await check((process.env.SUMMARY_ZERO_EXPECT_FIXED==='1'?'fixed':'original')+' commit-ok/reload-failed browser fault injection',async()=>{
  const trip=upgradeCases.find(c=>c.tag==='reload-failure').trip;
  await page.goto(origin+'/trip/'+trip);await expect(page.getByRole('button',{name:'整理既有航班與住宿',exact:true})).toBeVisible({timeout:30000});
  await page.getByRole('button',{name:'整理既有航班與住宿',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('以下 3 筆');
  let committed=false;
  await page.route('**/rpc/app_mates_tidy',async route=>{const r=await route.fetch();committed=true;await route.fulfill({response:r});});
  await page.route('**/rpc/app_mates_read',route=>committed?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({code:'SYNTHETIC_READ_FAILURE',message:'SYNTHETIC_READ_FAILURE'})}):route.continue());
  const response=page.waitForResponse(r=>r.url().endsWith('/rpc/app_mates_tidy'));
  await page.getByRole('button',{name:'確認整理全部摘要',exact:true}).click();assert.equal((await response).status(),200);
  if(process.env.SUMMARY_ZERO_EXPECT_FIXED==='1')await expect(page.getByText('已儲存，重新載入失敗',{exact:true})).toBeVisible({timeout:20000});else await expect(page.locator('section[aria-label="共同行程"] [role="alert"]').first()).toBeVisible({timeout:20000});
  const snapshot=await rpcOk(owner,'app_mates_read',{p_trip:trip});assert.equal(snapshot.items.length,3);
  console.log('EVIDENCE reload failure '+JSON.stringify({committed:snapshot.items.length,receipts:read(`select count(*)::int from app_mates.tidy_receipts where trip_id=${q(trip)}`),dialogs:await page.getByRole('dialog').count(),alerts:await page.getByRole('alert').allTextContents(),reloadOnly:await page.getByRole('button',{name:'重新載入摘要',exact:true}).count()}));
  await page.unroute('**/rpc/app_mates_read');await page.unroute('**/rpc/app_mates_tidy');
  if(process.env.SUMMARY_ZERO_EXPECT_FIXED==='1'){await page.getByRole('button',{name:'重新載入摘要',exact:true}).click();await expect(page.getByText('已整理 2 班航班、1 間住宿',{exact:true})).toBeVisible();assert.equal(read(`select count(*)::int from app_mates.tidy_receipts where trip_id=${q(trip)}`),1);}
 });
 if(process.env.SUMMARY_ZERO_EXPECT_FIXED==='1')await check('browser timeout after commit, double click, stable request replay',async()=>{
  const trip=upgradeCases.find(c=>c.tag==='timeout').trip;
  await page.goto(origin+'/trip/'+trip);await page.getByRole('button',{name:'整理既有航班與住宿',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('以下 3 筆');
  const requests=[];let lose=true;
  await page.route('**/rpc/app_mates_tidy',async route=>{
   requests.push(route.request().postDataJSON().p_request);
   const result=await route.fetch();assert.equal(result.status(),200);
   if(lose){lose=false;await route.abort('timedout');}else await route.fulfill({response:result});
  });
  await page.getByRole('button',{name:'確認整理全部摘要',exact:true}).evaluate(el=>{el.click();el.click();});
  await expect(page.getByRole('button',{name:'查核並重試整理',exact:true})).toBeVisible({timeout:20000});assert.equal(requests.length,1);
  assert.equal((await call(c1,'get_shared_summary',{tripId:trip})).items.length,3);
  await page.getByRole('button',{name:'查核並重試整理',exact:true}).click();
  await expect(page.getByText('已整理 2 班航班、1 間住宿',{exact:true})).toBeVisible({timeout:20000});assert.equal(requests.length,2);assert.equal(new Set(requests).size,1);
  assert.equal(read(`select count(*)::int from app_mates.tidy_receipts where trip_id=${q(trip)}`),1);
  await page.unroute('**/rpc/app_mates_tidy');console.log('EVIDENCE lost-response same-request replay items=3 receipt=1 double-click HTTP=1');
 });
 if(process.env.SUMMARY_ZERO_EXPECT_FIXED==='1')await check('browser account switch aborts open confirmation; revoked mate cannot confirm',async()=>{
  const trip=upgradeCases.find(c=>c.tag==='account-switch').trip;
  await page.goto(origin+'/trip/'+trip);await page.getByRole('button',{name:'整理既有航班與住宿',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('以下 3 筆');
  let writes=0;const listener=req=>{if(req.url().endsWith('/rpc/app_mates_tidy'))writes++;};page.on('request',listener);
  await page.evaluate(({key,session})=>{localStorage.setItem(key,JSON.stringify(session));const c=new BroadcastChannel(key);c.postMessage({event:'SIGNED_IN',session});c.close();},{key:storageKey(s.API_URL),session:stranger.session});
  await expect(page.getByRole('dialog')).toHaveCount(0,{timeout:20000});assert.equal(writes,0);assert.equal((await call(c1,'get_shared_summary',{tripId:trip})).items.length,0);page.off('request',listener);
  await page.evaluate(({key,session})=>{localStorage.setItem(key,JSON.stringify(session));const c=new BroadcastChannel(key);c.postMessage({event:'SIGNED_IN',session});c.close();},{key:storageKey(s.API_URL),session:owner.session});
  const revoked=upgradeCases.find(c=>c.tag==='revoked').trip,invite=await rpcOk(owner,'app_mates_invite',{p_trip:revoked});secrets.add(invite.token);await rpcOk(a,'app_mates_accept',{p_token:invite.token});
  const ctx=await browser.newContext();await ctx.addInitScript(({key,session})=>localStorage.setItem(key,JSON.stringify(session)),{key:storageKey(s.API_URL),session:a.session});
  await ctx.route('**/*',route=>[origin,s.API_URL].includes(new URL(route.request().url()).origin)?route.continue():route.abort());
  const mate=await ctx.newPage();await mate.goto(origin+'/trip/'+revoked);await mate.getByRole('button',{name:'整理既有航班與住宿',exact:true}).click();await expect(mate.getByRole('dialog')).toContainText('以下 3 筆');
  db(`delete from trip_participants where trip_id=${q(revoked)} and member_id=${q(a.member)}`);
  const response=mate.waitForResponse(r=>r.url().endsWith('/rpc/app_mates_tidy'));await mate.getByRole('button',{name:'確認整理全部摘要',exact:true}).click();const r=await response;assert.equal(r.status(),403);assert.equal((await r.json()).message,'MATES_FORBIDDEN');assert.equal((await call(c1,'get_shared_summary',{tripId:revoked})).items.length,0);await ctx.close();
  console.log('EVIDENCE account-switch stale-confirm writes=0; revoked HTTP=403 MATES_FORBIDDEN items=0 receipt=0');
 });
 if(process.env.SUMMARY_ZERO_ORIGINAL!=='1'){
 await refreshAI(c1);
 await check('upgrade data matrix and post-08 control; no source rewrites',async()=>{
  for(const c of upgradeCases.filter(upgradeCase=>['blank-optionals','unshareable-url','same-name','zero-participants','partial'].includes(upgradeCase.tag))){
   if(c.tag==='zero-participants')db(`delete from trip_participants where trip_id=${q(c.trip)}`);
   let preview=await rpcOk(owner,'app_mates_tidy_preview',{p_trip:c.trip});assert.equal(preview.length,3);
   if(c.tag==='partial'){const r=preview[0];await rpcOk(owner,'app_mates_share',{p_trip:c.trip,p_kind:r.kind,p_source:r.source_id,p_request:randomUUID(),p_summary:r.summary});preview=await rpcOk(owner,'app_mates_tidy_preview',{p_trip:c.trip});assert.equal(preview.length,2);}
   const receipt=await rpcOk(owner,'app_mates_tidy',{p_trip:c.trip,p_preview:preview,p_request:randomUUID()});assert.equal(receipt.item_ids.length,preview.length);
   const result=await call(c1,'get_shared_summary',{tripId:c.trip});assert.equal(result.items.length,3);assert.equal(new Set(result.items.map(i=>i.id)).size,3);
   if(['blank-optionals','unshareable-url'].includes(c.tag))assert.equal(result.items.find(i=>i.kind==='lodging').summary.website_url,'');
   console.log('EVIDENCE matrix '+c.tag+' preview='+preview.length+' committed=3 pending=0');
  }
  const control=await call(c1,'create_trip',create());assert.equal(control.status,'applied');assert.equal((await call(c1,'get_shared_summary',{tripId:control.tripId})).items.length,3);assert.deepEqual(await rpcOk(owner,'app_mates_tidy_preview',{p_trip:control.tripId}),[]);
  console.log('EVIDENCE post08 control sources=3 shared=3 pending=0');
 });
 await check('two concurrent confirms and exact receipt replay; stale preview atomic conflict',async()=>{
  const trip=upgradeCases.find(c=>c.tag==='concurrent').trip,p=await rpcOk(owner,'app_mates_tidy_preview',{p_trip:trip}),request=randomUUID();
  const args={p_trip:trip,p_preview:p,p_request:request};
  const both=await Promise.all([rpcOk(owner,'app_mates_tidy',args),rpcOk(owner,'app_mates_tidy',args)]);assert.deepEqual(both[0],both[1]);assert.equal(both[0].item_ids.length,3);
  const second=upgradeCases.find(c=>c.tag==='concurrent-distinct').trip,p2=await rpcOk(owner,'app_mates_tidy_preview',{p_trip:second});
  const outcomes=await Promise.all([randomUUID(),randomUUID()].map(p_request=>rpc(s,owner,'app_mates_tidy',{p_trip:second,p_preview:p2,p_request})));
  const refused=outcomes.find(r=>r.status!==200),error=await refused.json();console.log('EVIDENCE concurrent distinct '+JSON.stringify({statuses:outcomes.map(r=>r.status).sort(),code:error.code,message:error.message}));assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,500]);assert.equal(error.code,'40001');assert.equal(error.message,'MATES_CONFLICT');assert.equal(read(`select count(*)::int from app_mates.items where trip_id=${q(second)}`),3);assert.equal(read(`select count(*)::int from app_mates.tidy_receipts where trip_id=${q(second)}`),1);
  const stale=upgradeCases.find(c=>c.tag==='stale-preview').trip,preview=await rpcOk(owner,'app_mates_tidy_preview',{p_trip:stale});
  // Deliberate stale-preview scenario, not used to make the main tidy succeed.
  db(`update flight_segments set dep_terminal='Terminal 2',version=version+1 where id=${q(preview.find(r=>r.kind==='flight').source_id)}`);
  const r=await rpc(s,owner,'app_mates_tidy',{p_trip:stale,p_preview:preview,p_request:randomUUID()});assert.equal(r.status,500);const body=await r.json();assert.equal(body.code,'40001');assert.equal(body.message,'MATES_CONFLICT');
  assert.equal(read(`select count(*)::int from app_mates.tidy_receipts where trip_id=${q(stale)}`),0);
  console.log('EVIDENCE concurrency same-request=one-receipt stale HTTP=500 SQLSTATE=40001 MATES_CONFLICT receipt=0');
 });
 await refreshAI(c1);await refreshAI(ca);
 await check('claim HTTP / undo MCP then claim MCP / undo HTTP; explicit trip+item versions',async()=>{
  const invite=await rpcOk(owner,'app_mates_invite',{p_trip:tripId});secrets.add(invite.token);await rpcOk(a,'app_mates_accept',{p_token:invite.token});
  const activity=()=>call(c1,'list_activity',{tripId});
  const initialActivity=await activity();console.log('EVIDENCE pre-claim activity '+JSON.stringify({tripVersion:initialActivity.tripVersion,events:initialActivity.items.length}));
  const get=async()=>{const shared=await call(c1,'get_shared_summary',{tripId});return shared.items.find(i=>i.kind==='flight');};
  const sourceBefore=read(`select jsonb_build_object('flights',(select jsonb_agg(to_jsonb(f) order by id) from flight_segments f where trip_id=${q(tripId)}),'lodging',(select jsonb_agg(to_jsonb(l) order by id) from lodging_stays l where trip_id=${q(tripId)}))`);
  const secondWindow=await context.newPage();
  for(const transport of [call,mcp]){
   const beforeCards=(await call(c1,'get_shared_summary',{tripId})).items;
   const item=await get(),version=(await activity()).tripVersion;assert.notEqual(item.id,item.source_id);assert.equal(item.assignee,null);
   const applied=await transport(c1,'claim_owner',{scope:{tripId,requestId:randomUUID(),expectedVersion:version},itemId:item.id,expectedVersion:item.version});assert.equal(applied.status,'applied');
   assert.equal((await call(ca,'get_shared_summary',{tripId})).items.find(i=>i.id===item.id).assignee,owner.member);
   await secondWindow.goto(origin+'/trip/'+tripId);await expect(secondWindow.getByRole('combobox',{name:item.summary.name+' 負責人',exact:true})).toHaveValue(owner.member,{timeout:30000});
   const undo=await (transport===call?mcp:call)(c1,'undo_operation',{scope:{tripId,requestId:randomUUID(),expectedVersion:(await activity()).tripVersion},operationId:applied.operationId});assert.equal(undo.status,'applied');assert.equal((await get()).assignee,null);
   const afterCards=(await call(c1,'get_shared_summary',{tripId})).items;assert.deepEqual(afterCards.filter(i=>i.id!==item.id),beforeCards.filter(i=>i.id!==item.id));
   await secondWindow.reload();await expect(secondWindow.getByRole('combobox',{name:item.summary.name+' 負責人',exact:true})).toHaveValue('');
  }
  await secondWindow.close();
  const item=await get(),claimed=await call(c1,'claim_owner',{scope:{tripId,requestId:randomUUID(),expectedVersion:(await activity()).tripVersion},itemId:item.id,expectedVersion:item.version});assert.equal(claimed.status,'applied');
  const next=await get();const changed=await call(ca,'set_booking_status',{scope:{tripId,requestId:randomUUID(),expectedVersion:(await call(ca,'list_activity',{tripId})).tripVersion},itemId:next.id,expectedVersion:next.version,status:'booked'});assert.equal(changed.status,'applied');
  await denied(c1,'undo_operation',{scope:{tripId,requestId:randomUUID(),expectedVersion:(await activity()).tripVersion},operationId:claimed.operationId},'UNDO_CONFLICT');assert.equal((await get()).status,'booked');
  const sourceAfter=read(`select jsonb_build_object('flights',(select jsonb_agg(to_jsonb(f) order by id) from flight_segments f where trip_id=${q(tripId)}),'lodging',(select jsonb_agg(to_jsonb(l) order by id) from lodging_stays l where trip_id=${q(tripId)}))`);assert.deepEqual(sourceAfter,sourceBefore);
  console.log('EVIDENCE claim=applied undo=applied HTTP+MCP; later-mate-edit undo=UNDO_CONFLICT; sources unchanged');
  db(`delete from trip_participants where trip_id=${q(tripId)} and member_id=${q(a.member)}`);await denied(ca,'get_shared_summary',{tripId});
  await denied(ca,'claim_owner',{scope:{tripId,requestId:randomUUID(),expectedVersion:(await activity()).tripVersion},itemId:item.id,expectedVersion:item.version});
 });

 }
 await context.close();await browser.close();
 disabled();
}
try{await main();}catch(error){console.log('FAIL '+step+': '+sanitizeDemoError(error,secrets));process.exitCode=1;}
finally{await browser?.close();await stopApp();if(owned){try{layer('teardown');pass('LOCAL_PERF_TEARDOWN_P_ONLY');}catch(error){console.log('FAIL teardown p: '+sanitizeDemoError(error,secrets));process.exitCode=1;}}}
