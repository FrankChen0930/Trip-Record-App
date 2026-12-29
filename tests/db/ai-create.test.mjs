import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {executeRead} from '../../lib/ai-ops/service.ts';
import {SupabaseReadPort} from '../../lib/ai-ops/port.ts';
import {SupabaseRepository} from '../../lib/server/repository.ts';
import {randomUUID,createHash} from 'node:crypto';
import {OAuthStore,hashToken,opaqueToken} from '../../lib/ai-connect/oauth.ts';
import {pgliteFixture} from '../../scripts/ai-ops/pglite.mjs';
let f,db,owner,clientId,migrationRole,legacyPermissions,stage4Permissions;
// Compare named ACL edges (including grantors/options), independent of recreated OIDs.
async function permissions(roles=null) {
 return (await db.query(`with objects as (
  select 'schema:'||nspname key,nspacl acl,nspowner owner,'n'::"char" kind from pg_namespace where nspname !~ '^(pg_|information_schema)'
  union all select 'relation:'||n.nspname||'.'||c.relname,c.relacl,c.relowner,'r'::"char" from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname !~ '^(pg_|information_schema)' and c.relkind in ('r','p','v','m','S')
  union all select 'column:'||n.nspname||'.'||c.relname||'.'||a.attname,coalesce(a.attacl,'{}'::aclitem[]),c.relowner,'c'::"char" from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname !~ '^(pg_|information_schema)' and a.attnum>0 and not a.attisdropped
  union all select 'function:'||p.oid::regprocedure::text,p.proacl,p.proowner,'f'::"char" from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname !~ '^(pg_|information_schema)'
 ), edges as (
  select o.key,pg_get_userbyid(a.grantor) grantor,case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end grantee,a.privilege_type,a.is_grantable
  from objects o cross join lateral aclexplode(case when cardinality(o.acl)=0 then null else coalesce(o.acl,acldefault(o.kind,o.owner)) end) a
 ) select key,coalesce((select jsonb_agg(to_jsonb(e) order by grantor,grantee,privilege_type,is_grantable) from edges e where e.key=o.key and ($1::text[] is null or e.grantee=any($1))),'[]'::jsonb) acl
 from objects o order by key`,[roles])).rows;
}
async function memberships() {
 return (await db.query(`select pg_get_userbyid(roleid) role,pg_get_userbyid(member) member,pg_get_userbyid(grantor) grantor,admin_option,inherit_option,set_option from pg_auth_members order by 1,2,3`)).rows;
}
const legacyRoles=['app_import_adapter','ai_connect_broker','ai_connect_proposal_reader','ai_ops_confirmation_writer','ai_ops_p4b3_writer','synthetic_create_broker_login'];
async function assertPermissions(before,roles=null) {
 const keys=new Set(before.map(r=>r.key));
 assert.deepEqual((await permissions(roles)).filter(r=>keys.has(r.key)),before);
}
async function migrate(name) {
 await db.exec(`set role "${migrationRole}"`);
 try {await db.exec(await sql(name));} catch(e){await db.exec('rollback');throw e;}finally {await db.exec('reset role');}
}
const sql=n=>readFile(new URL(`../../supabase/production/ai/${n}.sql`,import.meta.url),'utf8');
async function as(actor,run) {
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role:'authenticated'})]);
 await db.exec('set role authenticated');
 try {return await run();}finally{await db.exec('reset role');}
}
async function rpc(name,args,actor=owner) {
 return as(actor,async()=>{try{return (await db.query(`select public.${name}(${Object.keys(args).map((k,n)=>`${k}=>$${n+1}`).join(',')}) value`,Object.values(args).map(v=>v && typeof v==='object' && !Array.isArray(v)?JSON.stringify(v):v))).rows[0].value;}catch(e){throw new Error(e.message,{cause:e});}});
}
const flight=()=>({flightNumber:'ZZ123',departure:{airport:'TPE',date:'2035-01-16',time:'09:00',timezone:'Asia/Taipei'},arrival:{airport:'CJU',date:'2035-01-16',time:'12:00',timezone:'Asia/Seoul'},status:'tentative'});
const lodging=()=>({name:'合成住宿',checkIn:'2035-01-16',checkOut:'2035-01-20',timezone:'Asia/Seoul',status:'confirmed'});
const input=()=>({requestId:randomUUID(),name:'合成五日旅行',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Seoul',currency:'KRW',travelers:4,flights:[flight(),{...flight(),flightNumber:'ZZ456',departure:{airport:'CJU',date:'2035-01-20',time:'19:00',timezone:'Asia/Seoul'},arrival:{airport:'TPE',date:'2035-01-20',time:'21:00',timezone:'Asia/Taipei'},status:'confirmed'}],lodgings:[lodging()],note:'合成備註，不入帳'});
const oauthConfig={issuer:'https://synthetic.invalid',resource:'https://synthetic.invalid/api/mcp',redirects:['https://callback.example.test/oauth']};
const verifier='v'.repeat(43);
const challenge=createHash('sha256').update(verifier).digest('base64url');
function exchange(code,client,more={}) {
 const store=new OAuthStore({async transaction(run){
  await db.exec('begin;set local role ai_connect_broker');
  try {const r=await run(db);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}
 }});
 return store.exchange(new URLSearchParams({grant_type:'authorization_code',client_id:client,resource:oauthConfig.resource,redirect_uri:oauthConfig.redirects[0],code_verifier:verifier,code,...more}),oauthConfig);
}
async function grant({ops=['list_trips','get_itinerary','create_trip','add_flight','add_lodging'],mode='accessible',trips=[],excluded=[],actor=owner,client=clientId,pending=false}={}) {
 const code=opaqueToken();
 const id=await rpc('ai_connect_authorize',{p_client:client,p_trips:trips,p_operations:ops,p_resource:oauthConfig.resource,p_hash:hashToken(code),p_redirect:oauthConfig.redirects[0],p_challenge:challenge,p_mode:mode,p_excluded:excluded},actor);
 if(pending) return {id,code};
 await exchange(code,client);return id;
}
const prepare=(g,i=input(),op='create_trip')=>rpc('ai_create_proposal',{p_action:'prepare',p_grant:g,p_operation:op,p_input:i});
const confirm=(p,group=f.fixture.group,more={})=>rpc('ai_create_proposal',{p_action:'confirm',p_id:p.id,p_hash:p.hash,p_version:p.version,p_group:group,...more});
before(async()=>{
 f=await pgliteFixture({disposableReal:true,mates:false});db=f.db;owner=f.fixture.actors[0];
 migrationRole=(await db.query('select current_user name')).rows[0].name;
 if(!process.env.DB_TEST_URL) {
  await db.exec(`create role synthetic_create_migration_owner nosuperuser nobypassrls createrole inherit;grant "${migrationRole}" to synthetic_create_migration_owner with inherit true,set false;grant app_import_adapter to synthetic_create_migration_owner with admin true,inherit false,set false`);
  migrationRole='synthetic_create_migration_owner';
 }
 for(const name of ['01_ai_connect','02_ai_confirmations','03_ai_drafts']) {
  try {await migrate(name);} catch(e){await db.exec('rollback');throw new Error(name+': '+e.message,{cause:e});}
 }
 await db.exec('grant ai_connect_broker to current_user with inherit false,set true');
 // Model production's isolated broker LOGIN without granting it fixture powers.
 await db.exec('create role synthetic_create_broker_login login nosuperuser nobypassrls nocreaterole nocreatedb inherit;grant ai_connect_broker to synthetic_create_broker_login');
 legacyPermissions=await permissions(legacyRoles);
 const legacyMemberships=await memberships();
 await migrate('04_ai_create');
 await assertPermissions(legacyPermissions,legacyRoles);
 const onlyLegacy=rows=>rows.filter(r=>legacyRoles.includes(r.role)||legacyRoles.includes(r.member));
 assert.deepEqual(onlyLegacy(await memberships()),onlyLegacy(legacyMemberships));
 stage4Permissions=await permissions();
 const stage4Memberships=await memberships();
 await migrate('05_ai_expense');
 await assertPermissions(legacyPermissions,legacyRoles);
 assert.deepEqual(await memberships(),stage4Memberships);
 await db.query("update trip_members set nickname='合成付款人' where id=$1",[owner.member]);
 await db.query("update trip_members set nickname='合成分帳人' where id=$1",[f.fixture.actors[1].member]);
 if(process.env.DB_TEST_TRAVEL_MATES==='1')await migrate('06_travel_mates');
 clientId=(await db.query("insert into ai_connect.clients(name,redirect_uris) values('合成連線',array['https://callback.example.test/oauth']) returning id")).rows[0].id;
});
after(async()=>db?.close());
test('create trip and original bookings/wallet in one transaction, one receipt and no invented members/payments',async()=>{
 const g=await grant(),i=input(),p=await prepare(g,i);
 assert.equal((await prepare(g,i)).id,p.id);
 await assert.rejects(prepare(g,{...i,name:'不同內容'}),/IDEMPOTENCY_CONTENT_CONFLICT/);
 const before=(await db.query('select count(*)::int n from trips')).rows[0].n;
 assert.equal(p.result,null);
 const r=await confirm(p);assert.ok(r.result.tripId);
 assert.equal((await db.query('select count(*)::int n from trips')).rows[0].n,before+1);
 const tid=r.result.tripId;
 assert.equal((await db.query('select count(*)::int n from flight_segments where trip_id=$1',[tid])).rows[0].n,2);
 const stay=(await db.query('select check_out_local::date-check_in_local::date nights from lodging_stays where trip_id=$1',[tid])).rows[0];assert.equal(stay.nights,4);
 assert.deepEqual((await db.query('select reservation_status,payment_status,ticket_status from wallet_items where trip_id=$1 order by reservation_status',[tid])).rows.map(w=>w.reservation_status),['draft','reserved','reserved']);
 assert.equal((await db.query('select count(*)::int n from trip_participants where trip_id=$1',[tid])).rows[0].n,1);
 assert.equal((await db.query('select count(*)::int n from trip_expenses where trip_id=$1',[tid])).rows[0].n,0);
 assert.equal((await db.query('select base_currency from trips where id=$1',[tid])).rows[0].base_currency,'KRW');
 assert.deepEqual((await confirm(p)).result,r.result);
 assert.deepEqual((await prepare(g,i)).result,r.result);
 assert.ok((await rpc('ai_connect_effective_trips',{p_grant:g})).includes(tid));
 const client=f.client('organizer'),ctx={userId:owner.user,memberId:owner.member,repository:new SupabaseRepository(client),channel:'human',now:()=> '2035-01-10T00:00:00Z'};
 for(const day of [1,5]) {
  const itinerary=await executeRead(ctx,new SupabaseReadPort(client),{operation:'get_itinerary',tripId:tid,day});
  assert.equal(itinerary.ok,true,JSON.stringify(itinerary));
  const flight=itinerary.data.fixed.find(f=>f.type==='flight');assert.ok(flight);
  assert.equal(flight.startTimezone,day===1?'Asia/Taipei':'Asia/Seoul');assert.equal(flight.endTimezone,day===1?'Asia/Seoul':'Asia/Taipei');
 }

});
test('zero trips, partial scopes, explicit grants do not auto-add created trips',async()=>{
 const g=await grant({ops:['create_trip'],mode:'trips'});
 assert.deepEqual(await rpc('ai_connect_effective_trips',{p_grant:g}),[]);
 await assert.rejects(prepare(g),/FORBIDDEN/);
 const i=input();delete i.flights;delete i.lodgings;
 const p=await prepare(g,i),r=await confirm(p);assert.ok(r.result.tripId);
 assert.deepEqual(await rpc('ai_connect_effective_trips',{p_grant:g}),[]);
});
test('an actual zero-trip account can consent, prepare, then choose a newly eligible personal group',async()=>{
 const actor=f.fixture.actors[3],g=await grant({actor,mode:'created',ops:['list_trips','create_trip']});
 assert.deepEqual(await rpc('ai_connect_effective_trips',{p_grant:g},actor),[]);
 const i={requestId:'synthetic-zero-account',name:'合成個人旅程',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Seoul'};
 const p=await rpc('ai_create_proposal',{p_action:'prepare',p_grant:g,p_operation:'create_trip',p_input:i},actor);
 assert.deepEqual(p.groups,[]);
 const args={p_action:'confirm',p_id:p.id,p_hash:p.hash,p_version:p.version,p_group:f.fixture.group};
 await assert.rejects(rpc('ai_create_proposal',args,actor),/TRIP_FORBIDDEN/);
 const group=randomUUID();await db.query("insert into groups(id,name) values($1,'合成零旅程個人群組')",[group]);await db.query("insert into group_members(group_id,member_id,role) values($1,$2,'member')",[group,actor.member]);
 const r=await rpc('ai_create_proposal',{...args,p_group:group},actor);
 assert.deepEqual(await rpc('ai_connect_effective_trips',{p_grant:g},actor),[r.result.tripId]);
});
test('pending replacement preserves old authority through failed/expired/PKCE exchanges; success affects only same user/client',async()=>{
 const other=(await db.query("insert into ai_connect.clients(name,redirect_uris) values('合成另一平台',array['https://callback.example.test/oauth']) returning id")).rows[0].id;
 const a=await grant(),b=await grant({client:other});
 const otherUser=await grant({actor:f.fixture.actors[3]});
 const p=await grant({pending:true});
 assert.equal((await db.query('select revoked_at from ai_connect.grants where id=$1',[a])).rows[0].revoked_at,null);
 await assert.rejects(prepare(p.id),/PROPOSAL_REFUSED/);
 await assert.rejects(exchange(p.code,clientId,{code_verifier:'z'.repeat(43)}),/invalid_grant/);
 const expired=await grant({pending:true});await db.query("update ai_connect.codes set expires_at=now()-interval '1 second' where hash=$1",[hashToken(expired.code)]);
 await assert.rejects(exchange(expired.code,clientId),/invalid_grant/);
 assert.equal((await db.query('select revoked_at from ai_connect.grants where id=$1',[a])).rows[0].revoked_at,null);
 await prepare(a);
 // A failure after activation must roll back code use and the old-grant revocation too.
 await db.exec("create function public.synthetic_fail_tokens() returns trigger language plpgsql as $$begin raise exception 'SYNTHETIC_TOKEN_FAILURE';end $$;create trigger synthetic_fail before insert on ai_connect.tokens for each row execute function public.synthetic_fail_tokens()");
 try {await assert.rejects(exchange(p.code,clientId),/SYNTHETIC_TOKEN_FAILURE/);}finally {await db.exec('drop trigger synthetic_fail on ai_connect.tokens;drop function public.synthetic_fail_tokens()');}
 assert.equal((await db.query('select revoked_at from ai_connect.grants where id=$1',[a])).rows[0].revoked_at,null);
 assert.equal((await db.query('select used from ai_connect.codes where hash=$1',[hashToken(p.code)])).rows[0].used,false);
 await prepare(a);
 await exchange(p.code,clientId);
 assert.ok((await db.query('select revoked_at from ai_connect.grants where id=$1',[a])).rows[0].revoked_at);
 for(const id of [b,otherUser,p.id]) assert.equal((await db.query('select revoked_at from ai_connect.grants where id=$1',[id])).rows[0].revoked_at,null);
 const cancelled=await grant({pending:true});await rpc('ai_connect_revoke',{p_grant:cancelled.id});await assert.rejects(exchange(cancelled.code,clientId),/invalid_grant/);
 await db.exec('set role ai_connect_broker');
 try {
  await assert.rejects(db.query('update ai_connect.grants set revoked_at=null where id=$1',[a]));
  await assert.rejects(db.query("update ai_connect.grants set revoked_at='infinity' where id=$1",[a]));
  await assert.rejects(db.query('update ai_connect.grants set operations=$1 where id=$2',[['create_trip'],a]));
  await assert.rejects(db.query('select public.ai_connect_activate($1)',[hashToken(expired.code)]),/ACTIVATION_REFUSED/);
 }finally {await db.exec('reset role');}
});
test('revoke and cross-account refuse prepare, preview, confirm and replay',async()=>{
 const g=await grant(),p=await prepare(g);
 await assert.rejects(rpc('ai_create_proposal',{p_action:'read',p_id:p.id},f.fixture.actors[1]),/PROPOSAL_REFUSED/);
 await rpc('ai_connect_revoke',{p_grant:g});
 await assert.rejects(prepare(g),/PROPOSAL_REFUSED/);await assert.rejects(confirm(p),/PROPOSAL_REFUSED/);
});
test('hash/version tampering and wrong group cannot execute; alternative eligible group can be chosen',async()=>{
 const g=await grant(),p=await prepare(g);
 await assert.rejects(confirm(p,randomUUID()),/TRIP_FORBIDDEN/);
 await assert.rejects(confirm(p,f.fixture.group,{p_hash:'changed'}),/RECONFIRM_REQUIRED/);
 await assert.rejects(confirm(p,f.fixture.group,{p_version:2}),/RECONFIRM_REQUIRED/);
 const group=randomUUID();await db.query("insert into groups(id,name) values($1,'合成個人群組')",[group]);await db.query("insert into group_members(group_id,member_id,role) values($1,$2,'member')",[group,owner.member]);
 const preview=await rpc('ai_create_proposal',{p_action:'read',p_id:p.id});assert.ok(preview.groups.some(g=>g.id===group && g.personal));
 const r=await confirm(p,group);assert.equal((await db.query('select group_id from trips where id=$1',[r.result.tripId])).rows[0].group_id,group);
});
test('existing trip add flight/lodging, exclusion and lost eligibility hide only that trip',async()=>{
 const g=await grant({trips:[f.fixture.trip],mode:'trips'});
 const p=await prepare(g,{scope:{tripId:f.fixture.trip,requestId:'synthetic-flight'},flight:flight()},'add_flight');
 const r=await confirm(p);assert.equal(r.result.tripId,f.fixture.trip);
 const l=await prepare(g,{scope:{tripId:f.fixture.trip,requestId:'synthetic-stay'},lodging:lodging()},'add_lodging');await confirm(l);
 await rpc('ai_connect_adjust',{p_grant:g,p_trips:[f.fixture.trip],p_excluded:[f.fixture.trip]});
 assert.deepEqual(await rpc('ai_connect_effective_trips',{p_grant:g}),[]);
 await assert.rejects(confirm(p),/PROPOSAL_REFUSED/);
});
test('database rejects appendix extra keys, invalid dates, zones, times and nonpositive durations',async()=>{
 const g=await grant();
 for(const mutate of [i=>i.actor='forged',i=>i.startDate='2035-02-30',i=>i.timezone='invalid',i=>i.flights[0].departure.time='24:00',i=>i.flights[0].arrival.time='08:00',i=>i.lodgings[0].checkOut=i.lodgings[0].checkIn]) {
  const i=input();mutate(i);await assert.rejects(prepare(g,i));
 }
});
test('migration replay is harmless; restricted owners and broker cannot read/mint proposals',async()=>{
 await migrate('04_ai_create');
 const roles=(await db.query("select r.rolsuper,r.rolbypassrls,p.proconfig from pg_proc p join pg_roles r on p.proowner=r.oid where p.proname='ai_create_proposal'")).rows;assert.equal(roles.length,1);assert.equal(roles[0].rolsuper,false);assert.equal(roles[0].rolbypassrls,false);
 await db.exec('set role ai_connect_broker');try {await assert.rejects(db.query('select * from ai_create.proposals'));await assert.rejects(db.query('select * from public.trips'));}finally {await db.exec('reset role');}
 assert.equal((await db.query('select enabled from app_import.state')).rows[0].enabled,false);
});
test('two simultaneous confirm submissions produce exactly one trip and the same receipt',async()=>{
 const g=await grant(),p=await prepare(g),before=(await db.query('select count(*)::int n from trips')).rows[0].n;
 const results=await as(owner,()=>Promise.all([1,2].map(()=>db.query("select public.ai_create_proposal('confirm',p_id=>$1,p_hash=>$2,p_version=>$3,p_group=>$4) value",[p.id,p.hash,p.version,f.fixture.group]))));
 assert.deepEqual(results[0].rows[0].value.result,results[1].rows[0].value.result);
 assert.equal((await db.query('select count(*)::int n from trips')).rows[0].n,before+1);
});
test('changed content, expired consent and stale trip versions require fresh review without writes',async()=>{
 let g=await grant(),p=await prepare(g);
 await db.query("update ai_create.proposals set content=jsonb_set(content,'{name}','\"合成修改\"') where id=$1",[p.id]);
 await assert.rejects(confirm(p),/RECONFIRM_REQUIRED/);
 g=await grant();p=await prepare(g);await db.query("update ai_create.proposals set expires_at=now()-interval '1 second' where id=$1",[p.id]);await assert.rejects(confirm(p),/RECONFIRM_REQUIRED/);
 g=await grant({mode:'trips',trips:[f.fixture.trip]});p=await prepare(g,{scope:{tripId:f.fixture.trip,requestId:'synthetic-stale'},lodging:lodging()},'add_lodging');await db.query('update trips set name=name where id=$1',[f.fixture.trip]);await assert.rejects(confirm(p),/RECONFIRM_REQUIRED/);
 await db.query("update ai_connect.grants set expires_at=now()-interval '1 second' where id=$1",[g]);await assert.rejects(confirm(p),/PROPOSAL_REFUSED/);
});
test('dynamic modes include future eligible trips; exclusions and losing one trip retain others',async()=>{
 const g=await grant({mode:'created'}),p=await prepare(g),r=await confirm(p),tid=r.result.tripId;
 assert.ok((await rpc('ai_connect_effective_trips',{p_grant:g})).includes(tid));
 const client=f.client('organizer'),ctx={userId:owner.user,memberId:owner.member,repository:new SupabaseRepository(client),channel:'human',now:()=> '2035-01-10T00:00:00Z'};
 for(const day of [1,5]) {
  const itinerary=await executeRead(ctx,new SupabaseReadPort(client),{operation:'get_itinerary',tripId:tid,day});
  assert.equal(itinerary.ok,true,JSON.stringify(itinerary));
  const flight=itinerary.data.fixed.find(f=>f.type==='flight');assert.ok(flight);
  assert.equal(flight.startTimezone,day===1?'Asia/Taipei':'Asia/Seoul');assert.equal(flight.endTimezone,day===1?'Asia/Seoul':'Asia/Taipei');
 }

 await rpc('ai_connect_adjust',{p_grant:g,p_trips:[],p_excluded:[tid]});let ids=await rpc('ai_connect_effective_trips',{p_grant:g});assert.ok(!ids.includes(tid));assert.ok(ids.includes(f.fixture.trip));
 await rpc('ai_connect_adjust',{p_grant:g,p_trips:[],p_excluded:[]});
 await db.query('update trips set organizer_member_id=$1 where id=$2',[f.fixture.actors[1].member,tid]);
 ids=await rpc('ai_connect_effective_trips',{p_grant:g});assert.ok(!ids.includes(tid));assert.ok(ids.includes(f.fixture.trip));
});
test('mid-transaction booking failure rolls back trip and all bookings',async()=>{
 const g=await grant(),p=await prepare(g),before=(await db.query('select count(*)::int n from trips')).rows[0].n;
 await db.exec("create function public.synthetic_fail_wallet() returns trigger language plpgsql as $$begin raise exception 'SYNTHETIC_FAILURE';end $$;create trigger synthetic_fail before insert on wallet_items for each row execute function public.synthetic_fail_wallet()");
 try {await assert.rejects(confirm(p),/SYNTHETIC_FAILURE/);}finally {await db.exec('drop trigger synthetic_fail on wallet_items;drop function public.synthetic_fail_wallet()');}
 assert.equal((await db.query('select count(*)::int n from trips')).rows[0].n,before);
 assert.equal((await rpc('ai_create_proposal',{p_action:'read',p_id:p.id})).result,null);
});
test('rollback, repeated rollback and reapply preserve business rows',async()=>{
 if(process.env.DB_TEST_TRAVEL_MATES==='1')await migrate('06_travel_mates.rollback');
 const before=(await db.query('select count(*)::int n from trips')).rows[0].n;
 for(let n=0;n<2;n++) {try {
  await migrate('05_ai_expense.rollback');
  if(n===0) await assertPermissions(stage4Permissions);
  await migrate('04_ai_create.rollback');
 }catch(e){await db.exec('rollback');throw e;}}
 await assertPermissions(legacyPermissions,legacyRoles);
 assert.equal((await db.query('select count(*)::int n from trips')).rows[0].n,before);
 await migrate('04_ai_create');
 // Stage 04 must work independently before the expense migration is installed.
 for(const op of ['create_trip','add_flight','add_lodging']) {
  const i=op==='create_trip'?input():{scope:{tripId:f.fixture.trip,requestId:randomUUID()},...(op==='add_flight'?{flight:flight()}:{lodging:lodging()})};
  const a=await grant(),p=await prepare(a,i,op),b=await grant();
  assert.equal((await prepare(b,i,op)).id,p.id);
  await assert.rejects(prepare(b,{...i,unknown:'synthetic'},op),/INVALID_INPUT/);
  const receipt=await confirm(p);const c=await grant();assert.deepEqual((await prepare(c,i,op)).result,receipt.result);
 }
 await migrate('05_ai_expense');
 if(process.env.DB_TEST_TRAVEL_MATES==='1')await migrate('06_travel_mates');
});

test('broker LOGIN retains exactly one membership and no App or writer authority',async()=>{
 assert.deepEqual((await memberships()).filter(r=>r.member==='synthetic_create_broker_login').map(r=>r.role),['ai_connect_broker']);
 assert.deepEqual((await memberships()).filter(r=>r.member==='ai_connect_broker'),[]);
 const row=(await db.query(`select has_table_privilege('synthetic_create_broker_login','public.trips','select') app_read,
  has_table_privilege('synthetic_create_broker_login','ai_connect.grants','insert') mint_grants,
  pg_has_role('synthetic_create_broker_login','ai_create_writer','member') writer,
  pg_has_role('synthetic_create_broker_login','ai_connect_activator','member') activator`)).rows[0];
 assert.deepEqual(row,{app_read:false,mint_grants:false,writer:false,activator:false});
});

test('expense proposal validates date, minor units and explicit custom split; one atomic receipt',async()=>{
 const g=await grant({ops:['list_trips','add_expense'],mode:'trips',trips:[f.fixture.trip]});
 const i={scope:{tripId:f.fixture.trip,requestId:randomUUID()},expense:{name:'合成午餐',amount:12.34,currency:'USD',date:'2035-01-17'}};
 const p=await prepare(g,i,'add_expense');assert.equal(p.result,null);assert.ok(p.members.length);
 assert.equal((await prepare(g,i,'add_expense')).id,p.id);
 await assert.rejects(prepare(g,{...i,expense:{...i.expense,name:'其他'}},'add_expense'),/IDEMPOTENCY_CONTENT_CONFLICT/);
 await assert.rejects(confirm(p),/INVALID_INPUT/);
 const nickname=p.members[0].name,other=p.members[1].name;
 const choice={payer:nickname,splits:{[nickname]:5,[other]:7.34}};
 await assert.rejects(confirm(p,null,{p_expense_confirmation:{payer:nickname,splits:{[nickname]:12}}}),/INVALID_INPUT/);
 await assert.rejects(confirm(p,null,{p_expense_confirmation:{payer:'不在旅程',splits:{[nickname]:12.34}}}),/INVALID_INPUT/);
 const before=(await db.query('select count(*)::int n from trip_expenses')).rows[0].n;
 await db.exec("create function public.synthetic_fail_expense() returns trigger language plpgsql as $$begin raise exception 'SYNTHETIC_FAILURE';end $$;create trigger synthetic_fail_expense before insert on trip_expenses for each row execute function public.synthetic_fail_expense()");
 try {await assert.rejects(confirm(p,null,{p_expense_confirmation:choice}),/SYNTHETIC_FAILURE/);}finally {await db.exec('drop trigger synthetic_fail_expense on trip_expenses;drop function public.synthetic_fail_expense()');}
 assert.equal((await rpc('ai_create_proposal',{p_action:'read',p_id:p.id})).result,null);
 const r=await confirm(p,null,{p_expense_confirmation:choice});
 assert.equal(r.result.createdIds.length,1);
 assert.deepEqual((await confirm(p)).result,r.result);
 assert.equal((await db.query('select count(*)::int n from trip_expenses')).rows[0].n,before+1);
 const row=(await db.query('select * from trip_expenses where id=$1',[r.result.createdIds[0]])).rows[0];
 assert.deepEqual(row.split_details,choice.splits);assert.equal(row.payer,nickname);
 assert.equal(Number(row.amount_minor),1234);assert.equal(row.split_type,'custom');assert.equal(row.currency,'USD');assert.equal(row.created_by,owner.member);assert.equal(row.expense_date.toISOString().slice(0,10),'2035-01-17');
 for(const e of [{amount:0},{amount:-1},{amount:1.001},{currency:'KRW',amount:1.2},{currency:'CAD'},{date:'2035-01-21'},{date:'2035-02-30'}]) await assert.rejects(prepare(g,{scope:{...i.scope,requestId:randomUUID()},expense:{...i.expense,...e}},'add_expense'));
});
test('PG17 two backends: concurrent first confirms block, then return one execution/receipt for trip and expense',async(t)=>{
 if(!db.openPeer) {t.skip('PGlite cannot prove two-backend contention; run ai-create on PG17');return;}
 const g=await grant({ops:['create_trip','add_flight','add_lodging','add_expense']});
 const trip=await prepare(g);
 // Reuse the existing synthetic trip for expense.
 const expense=await prepare(g,{scope:{tripId:f.fixture.trip,requestId:randomUUID()},expense:{name:'合成競爭支出',amount:100,currency:'JPY',date:'2035-01-17'}},'add_expense');
 const peers=await Promise.all([db.openPeer(),db.openPeer()]);
 try {
  for(const peer of peers) {await peer.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:owner.user,role:'authenticated'})]);await peer.exec("set role authenticated;set statement_timeout='8s'");}
  const pids=await Promise.all(peers.map(peer=>peer.query('select pg_backend_pid() pid')));assert.notEqual(pids[0].rows[0].pid,pids[1].rows[0].pid);
  for(const p of [trip,expense]) {
   const choice=p.operation==='add_expense'?{payer:p.members[0].name,splits:{[p.members[0].name]:100}}:null;
   const table=p===trip?'trips':'trip_expenses',before=(await db.query(`select count(*)::int n from ${table}`)).rows[0].n;
   const query="select public.ai_create_proposal('confirm',p_id=>$1,p_hash=>$2,p_version=>$3,p_group=>$4,p_expense_confirmation=>$5) value",args=[p.id,p.hash,p.version,f.fixture.group,choice?JSON.stringify(choice):null];
   await peers[0].exec('begin');const first=await peers[0].query(query,args);
   const pending=peers[1].query(query,args);let blocked=false;
   for(let n=0;n<100;n++) {if((await db.query('select cardinality(pg_blocking_pids($1))>0 blocked',[pids[1].rows[0].pid])).rows[0].blocked){blocked=true;break;}await new Promise(r=>setTimeout(r,20));}
   assert.equal(blocked,true);await peers[0].exec('commit');const second=await pending;
   assert.deepEqual(first.rows[0].value.result,second.rows[0].value.result);
   assert.equal((await db.query(`select count(*)::int n from ${table}`)).rows[0].n,before+1);
  }
  t.diagnostic('PG17_AI_CREATE_TWO_BACKENDS_ONE_EXECUTION');
 }finally {await peers[0].exec('rollback');await Promise.all(peers.map(peer=>peer.close()));}
});
test('discovery capability RPC works for broker with Import disabled; no App data access',async()=>{
 await db.exec('set role ai_connect_broker');
 try {
  assert.deepEqual((await db.query('select public.ai_connect_proposals_supported() ops')).rows[0].ops,['create_trip','add_flight','add_lodging','add_expense',...(process.env.DB_TEST_TRAVEL_MATES==='1'?['propose_shared_update']:[])]);
  await assert.rejects(db.query('select * from app_import.state'));
  await assert.rejects(db.query('select * from trip_expenses'));
 }finally {await db.exec('reset role');}
 assert.equal((await db.query('select enabled from app_import.state')).rows[0].enabled,false);
});

test('stable principal idempotency survives re-consent for every create/expense operation and receipt',async()=>{
 const ops=['create_trip','add_flight','add_lodging','add_expense'];
 for(const op of ops) {
  const i=op==='create_trip'?input():{scope:{tripId:f.fixture.trip,requestId:randomUUID()},...(op==='add_flight'?{flight:flight()}:op==='add_lodging'?{lodging:lodging()}:{expense:{name:'合成重試支出',amount:100,currency:'JPY',date:'2035-01-17'}})};
  const a=await grant({ops}),p=await prepare(a,i,op),b=await grant({ops});
  const retry=await prepare(b,i,op);assert.equal(retry.id,p.id);
  await assert.rejects(prepare(b,{...i,...(op==='create_trip'?{name:'合成不同內容'}:{[op==='add_flight'?'flight':op==='add_lodging'?'lodging':'expense']:{...i[op==='add_flight'?'flight':op==='add_lodging'?'lodging':'expense'],...(op==='add_flight'?{flightNumber:'ZZ999'}:{name:'合成不同內容'})}})},op),/IDEMPOTENCY_CONTENT_CONFLICT/);
  const choice=op==='add_expense'?{p_expense_confirmation:{payer:retry.members[0].name,splits:{[retry.members[0].name]:100}}}:{};
  const receipt=await confirm(retry,f.fixture.group,choice);
  const c=await grant({ops});assert.deepEqual((await prepare(c,i,op)).result,receipt.result);assert.deepEqual((await confirm(p)).result,receipt.result);
  const limited=await grant({ops:['list_trips']});await assert.rejects(prepare(limited,i,op),/FORBIDDEN/);await assert.rejects(confirm(p),/FORBIDDEN/);
 }
});

test('refresh scope narrowing/widening leaves the existing token usable; exact reordered set succeeds',async()=>{
 const p=await grant({pending:true,ops:['list_trips','create_trip']}),tokens=await exchange(p.code,clientId);
 const params={grant_type:'refresh_token',refresh_token:tokens.refresh_token};
 const before=(await db.query('select count(*)::int n from ai_connect.tokens')).rows[0].n;
 for(const scope of ['list_trips','list_trips create_trip add_expense','']) await assert.rejects(exchange(p.code,clientId,{...params,scope}),/invalid_scope/);
 assert.equal((await db.query('select used from ai_connect.tokens where hash=$1',[hashToken(tokens.refresh_token)])).rows[0].used,false);
 assert.equal((await db.query('select count(*)::int n from ai_connect.tokens')).rows[0].n,before);
 assert.equal((await exchange(p.code,clientId,{...params,scope:'create_trip list_trips'})).scope,'list_trips create_trip');
});
test('request IDs are independent across operation families, clients and users',async()=>{
 const req=randomUUID(),g=await grant(),i={scope:{tripId:f.fixture.trip,requestId:req},flight:flight()};
 const a=await prepare(g,i,'add_flight');
 const b=await prepare(g,{scope:i.scope,lodging:lodging()},'add_lodging');assert.notEqual(a.id,b.id);
 const other=(await db.query("insert into ai_connect.clients(name,redirect_uris) values('合成獨立主體',array['https://callback.example.test/oauth']) returning id")).rows[0].id;
 assert.notEqual((await prepare(await grant({client:other}),i,'add_flight')).id,a.id);
 const tripInput={requestId:req,name:'合成不同使用者',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Seoul'};
 const own=await prepare(g,tripInput),actor=f.fixture.actors[3],otherGrant=await grant({actor});
 const foreign=await rpc('ai_create_proposal',{p_action:'prepare',p_grant:otherGrant,p_operation:'create_trip',p_input:tripInput},actor);assert.notEqual(foreign.id,own.id);
});
