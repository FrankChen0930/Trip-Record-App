/** Real local Auth + Next HTTP/MCP + browser proof. Owns only disposable p. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {guard,instance,sql,run,prepareWorkdir,toolEnv,pgEnv} from '../local/common.mjs';
import {perfTarget} from '../local/perf-sql.mjs';
import {fixture,newActor,rpc,literal as q,asActor,claims} from '../local/verify-support.mjs';
import {sanitizeDemoError} from './demo-errors.mjs';
import {unifiedScreenshots} from './unified-shots.mjs';
const origin='http://127.0.0.1:3200',callback=origin+'/synthetic-callback';
let step='guard disposable p',app,owned=false;
const secrets=new Set(),passes=[];
const pass=label=>{passes.push(label);console.log('PASS '+label);};
const check=async(label,fn)=>{step=label;disk();const v=await fn();pass(label);return v;};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function disk(){const r=spawnSync('df',['-B1','--output=avail','/mnt/d'],{encoding:'utf8'});assert.equal(r.status,0);const free=Number(r.stdout.trim().split('\n').at(-1));assert.ok(free>=50*1024**3,'D free < 50 GiB; stopped');return (free/1024**3).toFixed(2);}
function layer(command){if(command!=='teardown')disk();run(process.execPath,['scripts/local/perf-layer.mjs','--layer','p',command],{timeout:900000});}
async function stopApp(){if(!app)return;const child=app;app=undefined;const done=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await Promise.race([done,sleep(15000)]);if(child.exitCode===null){child.kill('SIGKILL');await done;}}
async function main(){
 guard();assert.deepEqual(process.argv.slice(2),['--layer','p']);assert.notEqual(process.env.NODE_ENV,'production');
 pass('D free >= 50 GiB ('+disk()+' GiB)');
 // A missing p directory is initialized only to make the exact scoped teardown possible.
 if(!existsSync(join(instance('p').directory,'supabase/config.toml')))prepareWorkdir('p',3200);
 await check('fresh p: teardown then up',async()=>{layer('teardown');owned=true;layer('up');});
 const s=perfTarget();for(const v of Object.values(s))if(typeof v==='string'&&v.length>20)secrets.add(v);
 const safeSql=(text,readonly=false)=>{const r=spawnSync('psql',['-X','--no-password','-qAt','-v','ON_ERROR_STOP=1','-f','-'],{input:text,encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024,env:{...toolEnv(),...pgEnv(s.DB_URL),PGSSLMODE:'disable',PGOPTIONS:'-c statement_timeout=60000'+(readonly?' -c default_transaction_read_only=on':'')}});if(r.status!==0)throw new Error('SQL: '+sanitizeDemoError(new Error(r.stderr),secrets));return r.stdout;};
 const db=text=>safeSql(text),read=text=>JSON.parse(safeSql(text,true));
 const disabled=()=>assert.equal(sql(s.DB_URL,'select enabled from app_import.state',{readonly:true}).trim(),'f');
 await check('AI Import disabled before production SQL 01..09',()=>{db('update app_import.state set enabled=false');disabled();});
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
 const oldScopes=[['list_trips','get_itinerary','list_candidates','get_vote_summary','list_drafts','list_activity','add_candidates','create_plan_draft','undo_action'],['list_trips','get_itinerary','get_shared_summary','propose_shared_update']];
 const hash=v=>createHash('sha256').update(v).digest('hex');
 const queryFor=(client,scope)=>{const verifier=randomBytes(32).toString('base64url');secrets.add(verifier);const query=new URLSearchParams({client_id:client.client_id,redirect_uri:callback,response_type:'code',code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',state:'synthetic-state',resource:origin+'/api/mcp'});if(scope!==undefined)query.set('scope',scope);return {query,verifier};};
 const olds=[];
 for(const [n,operations]of oldScopes.entries()){
  const client={client_id:randomUUID()},code=randomBytes(32).toString('base64url');secrets.add(code);
  db(`insert into ai_connect.clients(id,name,redirect_uris) values(${q(client.client_id)},${q('合成 Sites v4 '+(n+1))},array[${q(callback)}])`);
  const setup=queryFor(client,operations.join(' '));
  const grant=asActor(s,owner,`select public.ai_connect_authorize(${q(client.client_id)}::uuid,array[${q(f.trip)}]::uuid[],array[${operations.map(q).join(',')}]::text[],${q(origin+'/api/mcp')},${q(hash(code))},${q(callback)},${q(setup.query.get('code_challenge'))},'trips','{}'::uuid[]);`);
  olds.push({client,...setup,code,operations,grant,before:read(`select jsonb_build_object('operations',operations,'trips',trip_ids,'expiry',expires_at,'mode',grant_mode) from ai_connect.grants where id=${q(grant)}`)});
 }
 for(const name of ['07_unified_ai','08_shared_bookings','09_mates_tidy_fix'])db(readFileSync(new URL('../../supabase/production/ai/'+name+'.sql',import.meta.url),'utf8'));
 disabled();pass('install production SQL 01..09; real local Supabase Auth (owner/A/B/stranger)');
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
  const meta=await json('/.well-known/oauth-authorization-server');assert.equal(meta.issuer,origin);assert.ok(meta.scopes_supported.includes('claim_owner'));assert.equal(meta.trip_record_default_write_mode,'direct');
 });
 const register=label=>json('/oauth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_name:label,redirect_uris:[callback]})},201);
 const exchange=async(c,code)=>{const t=await json('/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:c.client.client_id,resource:origin+'/api/mcp',redirect_uri:callback,code,code_verifier:c.verifier})});for(const v of [t.access_token,t.refresh_token])secrets.add(v);return t;};
 const connect=async(label,actor,{scope,writeMode}={})=>{const client=await register(label),c={client,...queryFor(client,scope)};const preview=await json('/api/ai/connect/consent?'+c.query,{headers:headers(actor)});assert.equal(preview.grantMode,'accessible');assert.equal(preview.writeMode,'direct');const consent=await json('/api/ai/connect/consent',{method:'POST',headers:headers(actor),body:JSON.stringify({query:c.query.toString(),...(writeMode?{writeMode}:{})})});const code=new URL(consent.redirect).searchParams.get('code');secrets.add(code);c.tokens=await exchange(c,code);c.actor=actor;c.preview=preview;assert.deepEqual([...c.tokens.scope.split(' ')].sort(),[...preview.operations].sort());const grant=read(`select jsonb_build_object('infinite',expires_at='infinity'::timestamptz,'mode',grant_mode,'write',write_mode,'activity',unified_activity) from ai_connect.grants where client_id=${q(client.client_id)} and user_id=${q(actor.user)} and revoked_at is null`);assert.deepEqual(grant,{infinite:true,mode:'accessible',write:writeMode??'direct',activity:true});return c;};
 const raw=async(c,operation,input={})=>{const r=await fetch(origin+'/api/ai/v1/operations',{method:'POST',headers:{authorization:'Bearer '+c.tokens.access_token,'content-type':'application/json'},body:JSON.stringify({operation,input})});return {status:r.status,body:await r.json()};};
 const call=async(c,operation,input={})=>{const r=await raw(c,operation,input);assert.equal(r.status,200,operation+' HTTP '+r.status+' '+(r.body.error?.code??'unexpected response'));assert.equal(r.body.ok,true);return r.body.data;};
 const denied=async(c,operation,input={},code)=>{const r=await raw(c,operation,input);assert.ok(r.status>=400,operation+' should refuse');assert.equal(r.body.ok,false);if(code)assert.equal(r.body.error.code,code);return r;};
 const mcp=async(c,operation,input={})=>{const envelope=await json('/api/mcp',{method:'POST',headers:{authorization:'Bearer '+c.tokens.access_token,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:randomUUID(),method:'tools/call',params:{name:operation,arguments:input}})});assert.ok(!envelope.result.isError,JSON.stringify(envelope));const v=JSON.parse(envelope.result.content[0].text);assert.equal(v.ok,true);return v.data;};
 const c1=await check('01 new DCR omitted scope -> one-click accessible/future/direct consent -> token',()=>connect('合成 Sites v5',owner));
 const c2=await check('01 independent Claude DCR umbrella scope -> one-click consent -> token',()=>connect('合成 Claude',owner,{scope:'trip_record'}));
 await check('02 pre-07 v4 grants: exact 9/4 operations, trips and 30-day cap; old omitted scope invalid_scope',async()=>{
  for(const c of olds){c.tokens=await exchange(c,c.code);assert.deepEqual(c.tokens.scope.split(' '),c.operations);const row=read(`select jsonb_build_object('operations',operations,'trips',trip_ids,'expiry',expires_at,'mode',grant_mode) from ai_connect.grants where id=${q(c.grant)}`);assert.deepEqual(row,c.before);assert.ok(Date.parse(row.expiry)>Date.now()+29*86400000&&Date.parse(row.expiry)<Date.now()+31*86400000);await call(c,'list_trips');await call(c,'get_itinerary',{tripId:f.trip,day:1});const omitted=queryFor(c.client);const r=await json('/api/ai/connect/consent?'+omitted.query,{headers:headers(owner)},400);assert.equal(r.error,'invalid_scope');const badConsent=await json('/api/ai/connect/consent',{method:'POST',headers:headers(owner),body:JSON.stringify({query:omitted.query.toString()})},400);assert.equal(badConsent.error,'invalid_scope');await denied(c,'create_trip',{requestId:randomUUID(),name:'合成不可擴權',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Seoul'});}
  for(const operation of ['list_candidates','get_vote_summary','list_drafts'])await call(olds[0],operation,{tripId:f.trip});
  const added=await call(c1,'add_lodging',{scope:{tripId:f.trip,requestId:randomUUID()},lodging:{name:'合成舊授權住宿',checkIn:'2035-01-16',checkOut:'2035-01-20',timezone:'Asia/Seoul',status:'tentative'}});
  const before=(await call(olds[1],'get_shared_summary',{tripId:f.trip})).items.find(x=>x.source_id===added.createdIds[0]);
  const proposal=await call(olds[1],'propose_shared_update',{tripId:f.trip,itemId:before.id,expectedVersion:before.version,requestId:randomUUID(),patch:{status:'booked'}});assert.equal(proposal.status,'pending');assert.equal((await call(olds[1],'get_shared_summary',{tripId:f.trip})).items.find(x=>x.id===before.id).status,'pending');
  await rpcOk(owner,'app_mates_proposal',{p_trip:f.trip,p_id:proposal.proposalId,p_action:'confirm'});assert.equal((await call(olds[1],'get_shared_summary',{tripId:f.trip})).items.find(x=>x.id===before.id).status,'booked');
  await denied(olds[1],'claim_owner',{scope:{tripId:f.trip,requestId:randomUUID()},itemId:before.id,expectedVersion:before.version});
  const t=await json('/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:olds[0].client.client_id,resource:origin+'/api/mcp',refresh_token:olds[0].tokens.refresh_token})});olds[0].tokens=t;secrets.add(t.access_token);secrets.add(t.refresh_token);assert.deepEqual(t.scope.split(' '),oldScopes[0]);assert.deepEqual(read(`select jsonb_build_object('operations',operations,'trips',trip_ids,'expiry',expires_at,'mode',grant_mode) from ai_connect.grants where id=${q(olds[0].grant)}`),olds[0].before);
 });
 const flight=(number,day,from,to,time,end)=>({flightNumber:number,departure:{airport:from,date:day,time,timezone:from==='TPE'?'Asia/Taipei':'Asia/Seoul'},arrival:{airport:to,date:day,time:end,timezone:to==='TPE'?'Asia/Taipei':'Asia/Seoul'},status:'tentative'});
 const flights=[flight('ZZ101','2035-01-16','TPE','ICN','09:00','12:00'),flight('ZZ202','2035-01-20','ICN','TPE','19:00','21:00')];
 const lodging={name:'合成首爾旅店',checkIn:'2035-01-16',checkOut:'2035-01-20',timezone:'Asia/Seoul',status:'tentative',url:'https://www.booking.com/hotel/kr/synthetic-seoul.html'};
 const create={requestId:'unified-create',name:'合成共享韓國行',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Seoul',currency:'KRW',flights,lodgings:[lodging]};
 const created=await check('03 direct create_trip: 2 flights + Booking.com lodging; 3 public summaries; pending; future trip visible',async()=>{
  const receipt=await call(c1,'create_trip',create);assert.equal(receipt.status,'applied');const summary=await call(c1,'get_shared_summary',{tripId:receipt.tripId});assert.equal(summary.items.length,3);assert.equal(summary.items.find(x=>x.kind==='lodging').status,'pending');assert.equal(summary.items.find(x=>x.kind==='lodging').summary.website_url,lodging.url);assert.ok((await call(c1,'list_trips')).items.some(x=>x.id===receipt.tripId));assert.deepEqual(await call(c1,'create_trip',create),receipt);return receipt;
 });
 const tripId=created.tripId,scope=(trip=tripId)=>({tripId:trip,requestId:randomUUID()});
 const ca=await connect('合成旅伴甲 AI',a),cb=await connect('合成旅伴乙 AI',b),cs=await connect('合成陌生人 AI',stranger),cv=await connect('合成旁觀者 AI',spectator);
 await check('04 App RPC invite/join A; existing A connection sees joined trip without re-consent',async()=>{
  assert.ok(!(await call(ca,'list_trips')).items.some(x=>x.id===tripId));
  for(const actor of [a,b]){const invite=await rpcOk(owner,'app_mates_invite',{p_trip:tripId});secrets.add(invite.token);const joined=await rpcOk(actor,'app_mates_accept',{p_token:invite.token});assert.equal(joined.status,'joined');assert.equal(joined.tripId,tripId);}
  assert.ok((await call(ca,'list_trips')).items.some(x=>x.id===tripId));
 });
 const summary=(c=c1,trip=tripId)=>call(c,'get_shared_summary',{tripId:trip});
 const item=async(kind,c=c1,trip=tripId)=>(await summary(c,trip)).items.find(x=>x.kind===kind && (kind!=='flight'||x.summary.flight_no==='ZZ101'));
 const change=async(c,operation,kind,extra={},transport=call)=>{const it=await item(kind,c);return transport(c,operation,{scope:scope(),itemId:it.id,expectedVersion:it.version,...extra});};
 await check('05 HTTP + MCP: A claims flight, assigns B lodging, planner, booked; source terminal sync preserves assignee; activity actor/client/before/after',async()=>{
  await change(ca,'claim_owner','flight');await change(ca,'assign_owner','lodging',{memberId:b.member},mcp);
  const snap=await summary(ca);await mcp(ca,'set_planner',{scope:scope(),memberId:a.member,expectedVersion:snap.planner.version});await change(ca,'set_booking_status','lodging',{status:'booked'});
  const it=await item('flight'),v=read(`select version from flight_segments where id=${q(it.source_id)}`);
  await call(c1,'update_flight',{scope:scope(),itemId:it.source_id,expectedVersion:v,flight:{...flights[0],departure:{...flights[0].departure,terminal:'2'}}});
  const next=await item('flight');assert.equal(next.summary.dep_terminal,'2');assert.equal(next.assignee,a.member);assert.equal(next.id,it.id);
  const activity=await call(ca,'list_activity',{tripId});const entry=activity.items.find(x=>x.operation==='claim_owner');assert.ok(entry);assert.equal(entry.actor.clientId,ca.client.client_id);assert.ok(entry.actor);assert.ok(JSON.stringify(entry).includes('before')&&JSON.stringify(entry).includes('after'));
  db(`begin;${claims(owner)}insert into booking_private_details(owner_member_id,ref_type,ref_id,booking_code,e_ticket_no) values(${q(owner.member)},'flight_segment',${q(it.source_id)},'PRIVATE_REFERENCE_SENTINEL','PRIVATE_TICKET_SENTINEL');update flight_segments set notes='PRIVATE_ORDER_SENTINEL' where id=${q(it.source_id)};commit;`);
  for(const data of [await summary(),await call(c1,'list_activity',{tripId})])assert.doesNotMatch(JSON.stringify(data),/PRIVATE_|booking_code|e_ticket_no|payment_status|ticket_status/);
 });
 await check('06 A undo succeeds; B later edit causes UNDO_CONFLICT; exact request replay; concurrent two connections yield one conflict',async()=>{
  const changed=await change(ca,'set_booking_status','lodging',{status:'pending'});await call(ca,'undo_operation',{scope:scope(),operationId:changed.operationId});assert.equal((await item('lodging')).status,'booked');
  const changed2=await change(ca,'set_booking_status','lodging',{status:'pending'});await change(cb,'set_booking_status','lodging',{status:'booked'});await denied(ca,'undo_operation',{scope:scope(),operationId:changed2.operationId},'UNDO_CONFLICT');
  const it=await item('flight'),input={scope:scope(),itemId:it.id,expectedVersion:it.version,status:'booked'},r=await call(c1,'set_booking_status',input);assert.deepEqual(await call(c1,'set_booking_status',input),r);
  const fresh=await item('flight'),version=(await call(c1,'list_activity',{tripId})).tripVersion;
  const results=await Promise.all([c1,c2].map((c,n)=>raw(c,'set_booking_status',{scope:{...scope(),expectedVersion:version},itemId:fresh.id,expectedVersion:fresh.version,status:n?'cancelled':'pending'})));
  assert.equal(results.filter(x=>x.body.ok).length,1);assert.equal(results.filter(x=>x.body.error?.code==='VERSION_CONFLICT').length,1);
  await change(ca,'set_booking_status','flight',{status:'booked'});
 });
 let expenseProposal;
 await check('07 Import disabled: direct candidates, inactive draft, itinerary add/update; tier3 expense pending then App confirm',async()=>{
  disabled();const r=await call(c1,'add_candidates',{scope:scope(),candidates:[{clientRef:'cafe',name:'合成咖啡館',category:'cafe'}],selectedRefs:['cafe']});assert.equal(r.status,'applied');
  const active=read(`select jsonb_build_object('active',active_plan_id) from trips where id=${q(tripId)}`);const draft=await call(c1,'create_plan_draft',{scope:scope(),name:'合成雨天草案',active:false,placements:[{candidateId:r.createdIds[0],day:2,start:'10:00',end:'11:00'}]});assert.equal(draft.status,'applied');assert.deepEqual(read(`select jsonb_build_object('active',active_plan_id) from trips where id=${q(tripId)}`),active);
  const added=await call(c1,'add_itinerary_item',{scope:scope(),item:{name:'合成散步',day:1,start:'14:00',end:'15:00'}});const id=added.id;assert.ok(id);const v=read(`select import_revision from trip_itinerary where id=${q(id)}`);await call(c1,'update_itinerary_item',{scope:scope(),itemId:id,expectedVersion:v,item:{name:'合成河岸散步',day:1,start:'14:30',end:'15:30'}});
  const expense={scope:scope(),expense:{name:'合成午餐',amount:1200,currency:'KRW',date:'2035-01-17'}};const count=()=>read(`select count(*)::int from trip_expenses where trip_id=${q(tripId)}`);const before=count();const p=await call(c1,'add_expense',expense);assert.equal(p.status,'pending');assert.equal(count(),before);const preview=await json('/api/ai/connect/proposals/'+p.authorizationId,{headers:headers(owner)});const payer=preview.members[0].name;
  const bad=await fetch(origin+'/api/ai/connect/proposals/'+p.authorizationId,{method:'POST',headers:headers(owner),body:JSON.stringify({hash:preview.hash,version:preview.version})});assert.equal(bad.status,403);
  const body=JSON.stringify({hash:preview.hash,version:preview.version,expenseConfirmation:{payer,splits:{[payer]:1200}}});const first=await json('/api/ai/connect/proposals/'+p.authorizationId,{method:'POST',headers:headers(owner),body});const second=await json('/api/ai/connect/proposals/'+p.authorizationId,{method:'POST',headers:headers(owner),body});assert.deepEqual(first.result,second.result);assert.equal(count(),before+1);
  expenseProposal=await call(c2,'add_expense',{...expense,scope:scope(),expense:{...expense.expense,name:'合成待確認晚餐'}});disabled();
 });
 let legacy,tidyTrip;
 await check('08 legacy zero participants: list/itinerary/shared/claim; stranger and limited spectator refused',async()=>{
  legacy=randomUUID();db(`insert into trips(id,name,group_id,organizer_member_id,start_date,end_date,legacy_eligible,legacy_group_edit,visibility) values(${q(legacy)},'合成舊旅程',${q(f.group)},${q(owner.member)},'2035-01-16','2035-01-20',true,true,'group_shared');delete from trip_participants where trip_id=${q(legacy)};insert into legacy_trip_access(trip_id,member_id) values(${q(legacy)},${q(owner.member)}),(${q(legacy)},${q(a.member)});insert into trip_itinerary(trip_id,day,location,item_type) values(${q(legacy)},1,'合成舊城散步','activity');insert into group_members(group_id,member_id,role) values(${q(f.group)},${q(spectator.member)},'member')`);
  db(`begin;select set_config('request.jwt.claims',${q(JSON.stringify({sub:owner.user,role:'authenticated'}))},true);insert into lodging_stays(trip_id,name,check_in_local,check_out_local,tz) values(${q(legacy)},'合成舊旅店','2035-01-16 15:00','2035-01-20 11:00','Asia/Seoul');commit;`);
  assert.ok((await call(ca,'list_trips')).items.some(x=>x.id===legacy));await call(ca,'get_itinerary',{tripId:legacy,day:1});const it=await item('lodging',ca,legacy);await call(ca,'claim_owner',{scope:scope(legacy),itemId:it.id,expectedVersion:it.version});
  await denied(cs,'get_shared_summary',{tripId:legacy});await denied(cs,'claim_owner',{scope:scope(legacy),itemId:it.id,expectedVersion:it.version});
  db(`update trips set visibility='limited' where id=${q(legacy)}`);await denied(cv,'get_shared_summary',{tripId:legacy});await denied(cv,'claim_owner',{scope:scope(legacy),itemId:it.id,expectedVersion:it.version});db(`update trips set visibility='group_shared' where id=${q(legacy)}`);
  assert.equal(read(`select count(*)::int from trip_participants where trip_id=${q(legacy)}`),0);
 });
 // Seed historical bookings while the projection trigger is disabled, as if they predated 08.
 const seedHistorical=()=>{const id=randomUUID();db(`begin;insert into trips(id,name,group_id,organizer_member_id,start_date,end_date,legacy_eligible,legacy_group_edit,visibility) values(${q(id)},'合成既有預訂整理',${q(f.group)},${q(owner.member)},'2035-01-16','2035-01-20',true,true,'group_shared');delete from trip_participants where trip_id=${q(id)};alter table flight_segments disable trigger user;alter table lodging_stays disable trigger user;
 insert into flight_segments(trip_id,flight_no,dep_airport,arr_airport,dep_local,arr_local,dep_tz,arr_tz,notes,created_by) values(${q(id)},'ZZ303','TPE','ICN','2035-01-16 09:00','2035-01-16 12:00','Asia/Taipei','Asia/Seoul','PRIVATE_ORDER_SENTINEL',${q(owner.member)});
 insert into lodging_stays(trip_id,name,check_in_local,check_out_local,tz,notes) values(${q(id)},'合成歷史旅店','2035-01-16 15:00','2035-01-20 11:00','Asia/Seoul','PRIVATE_ORDER_SENTINEL');alter table flight_segments enable trigger user;alter table lodging_stays enable trigger user;commit;`);return id;};
 await check('09 existing bookings tidy: legacy array + snapshot token; exact replay; stale token refused; no private data',async()=>{
  tidyTrip=seedHistorical();const source=(trip=tidyTrip)=>read(`select jsonb_build_object('flights',(select jsonb_agg(to_jsonb(t)) from flight_segments t where trip_id=${q(trip)}),'lodgings',(select jsonb_agg(to_jsonb(t)) from lodging_stays t where trip_id=${q(trip)}))`),before=source();const preview=await rpcOk(owner,'app_mates_tidy_preview',{p_trip:tidyTrip});assert.equal(preview.length,2);assert.doesNotMatch(JSON.stringify(preview),/PRIVATE_|notes|booking_code/);assert.equal((await summary(c1,tidyTrip)).items.length,0);const args={p_trip:tidyTrip,p_preview:preview,p_request:randomUUID()};const r=await rpcOk(owner,'app_mates_tidy',args);assert.equal(r.item_ids.length,2);assert.deepEqual(await rpcOk(owner,'app_mates_tidy',args),r);assert.deepEqual(source(),before);assert.deepEqual(await rpcOk(owner,'app_mates_tidy_preview',{p_trip:tidyTrip}),[]);
  const tokenTrip=seedHistorical(),tokenSource=source(tokenTrip),snapshot=await rpcOk(owner,'app_mates_tidy_preview_v2',{p_trip:tokenTrip});
  assert.equal(snapshot.rows.length,2);assert.match(snapshot.token,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(snapshot),/PRIVATE_|notes|booking_code/);
  assert.equal((await summary(c1,tokenTrip)).items.length,0);
  const tokenArgs={p_trip:tokenTrip,p_preview:{token:snapshot.token},p_request:randomUUID()};
  const tokenResult=await rpcOk(owner,'app_mates_tidy',tokenArgs);assert.equal(tokenResult.item_ids.length,2);assert.equal(new Set(tokenResult.item_ids).size,2);
  assert.deepEqual(await rpcOk(owner,'app_mates_tidy',tokenArgs),tokenResult);assert.deepEqual(source(tokenTrip),tokenSource);
  assert.deepEqual((await rpcOk(owner,'app_mates_tidy_preview_v2',{p_trip:tokenTrip})).rows,[]);
  const staleTrip=seedHistorical(),stale=await rpcOk(owner,'app_mates_tidy_preview_v2',{p_trip:staleTrip});assert.equal(stale.rows.length,2);
  db(`begin;alter table flight_segments disable trigger user;update flight_segments set version=version+1 where trip_id=${q(staleTrip)};alter table flight_segments enable trigger user;commit;`);
  const counts=()=>read(`select jsonb_build_object('items',(select count(*) from app_mates.items where trip_id=${q(staleTrip)}),'history',(select count(*) from app_mates.history where trip_id=${q(staleTrip)}),'receipts',(select count(*) from app_mates.tidy_receipts where trip_id=${q(staleTrip)}))`),beforeRefusal=counts();assert.deepEqual(beforeRefusal,{items:0,history:0,receipts:0});
  const refused=await rpc(s,owner,'app_mates_tidy',{p_trip:staleTrip,p_preview:{token:stale.token},p_request:randomUUID()});
  assert.ok(refused.status>=400,'stale snapshot must refuse');const failure=await refused.json();assert.equal(failure.code,'40001');assert.equal(failure.message,'MATES_CONFLICT');assert.deepEqual(counts(),beforeRefusal);
 });
 await check('10 propose grant writes pending; read_only grant writes refused',async()=>{
  const proposed=await connect('合成提案模式',owner,{writeMode:'propose'}),ro=await connect('合成唯讀模式',owner,{writeMode:'read_only'});const input={scope:scope(),candidates:[{clientRef:'proposal',name:'合成提案景點',category:'attraction'}],selectedRefs:['proposal']};assert.equal((await call(proposed,'add_candidates',input)).status,'pending');await denied(ro,'add_candidates',{...input,scope:scope()});await call(ro,'list_trips');
 });
 // Capture while all grants/members are live, including a fresh, unconfirmed tidy preview.
 const shotTidy=seedHistorical(),shotConsent={client:await register('合成畫面授權')};Object.assign(shotConsent,queryFor(shotConsent.client));
 await check('UI Chromium actual p App: mobile 390x844 + desktop 1280x800; consent/connections/shared/legacy/tidy/tier3',()=>unifiedScreenshots({s,owner,a,origin,tripId,legacy,tidyTrip:shotTidy,consentQuery:shotConsent.query.toString(),proposal:expenseProposal.authorizationId}));
 // Refresh once before revocation proofs, so five-minute expiry cannot masquerade as revocation.
 for(const c of [c1,c2,ca]){const tokens=await json('/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:c.client.client_id,resource:origin+'/api/mcp',refresh_token:c.tokens.refresh_token})});c.tokens=tokens;secrets.add(tokens.access_token);secrets.add(tokens.refresh_token);await call(c,'list_trips');}
 await check('11 revoke client 1 immediate read/refresh refusal; independent client 2 works',async()=>{
  const rows=await json('/api/ai/connect/connections',{headers:headers(owner)});const grant=rows.items.find(x=>x.client==='合成 Sites v5');assert.ok(grant);await json('/api/ai/connect/connections',{method:'POST',headers:headers(owner),body:JSON.stringify({grantId:grant.id})});assert.equal((await denied(c1,'list_trips')).status,401);
  const r=await json('/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:c1.client.client_id,resource:origin+'/api/mcp',refresh_token:c1.tokens.refresh_token})},400);assert.equal(r.error,'invalid_grant');await call(c2,'list_trips');
 });
 await check('11 suspend A: current token immediately refused; refresh refused',async()=>{
  db(`update trip_members set status='suspended' where id=${q(a.member)}`);assert.equal((await denied(ca,'list_trips')).status,401);await json('/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:ca.client.client_id,resource:origin+'/api/mcp',refresh_token:ca.tokens.refresh_token})},400);
 });
 await check('11 refresh rotation: old-token reuse revokes entire grant and new access token',async()=>{
  const c=await connect('合成輪替測試',owner),params=t=>new URLSearchParams({grant_type:'refresh_token',client_id:c.client.client_id,resource:origin+'/api/mcp',refresh_token:t});const old=c.tokens.refresh_token;
  c.tokens=await json('/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:params(old)});for(const v of [c.tokens.access_token,c.tokens.refresh_token])secrets.add(v);await call(c,'list_trips');const reused=await json('/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:params(old)},400);assert.equal(reused.error,'invalid_grant');assert.equal((await denied(c,'list_trips')).status,401);await call(c2,'list_trips');
 });
 disabled();pass('AI Import remains disabled; D free >= 50 GiB ('+disk()+' GiB)');
}
try{await main();}catch(error){console.log('FAIL '+step+': '+sanitizeDemoError(error,secrets));process.exitCode=1;}
finally{
 await stopApp();
 if(owned){try{layer('teardown');pass('LOCAL_PERF_TEARDOWN_P_ONLY');}catch(error){console.log('FAIL teardown p: '+sanitizeDemoError(error,secrets));process.exitCode=1;}}
 mkdirSync('docs/launch/shots/unified',{recursive:true});
 writeFileSync('docs/launch/shots/unified/pass-list.txt',passes.map(x=>'PASS '+x).join('\n')+'\n');
}
