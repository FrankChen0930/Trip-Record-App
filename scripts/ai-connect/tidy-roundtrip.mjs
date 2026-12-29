/** Real local Auth/PostgREST 04/05 -> 08 -> 09. Requires fresh disposable p.
 * node --experimental-strip-types scripts/ai-connect/tidy-roundtrip.mjs --layer p
 * Caller tears p down with perf-layer; never accesses another layer or App port.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {guard,sql} from '../local/common.mjs';
import {perfTarget} from '../local/perf-sql.mjs';
import {fixture,rpc,literal as q} from '../local/verify-support.mjs';
import {createMatesApi} from '../../features/travel-mates/api.ts';
import {captureSessionOperation} from '../../features/auth/sessionBoundary.ts';
let step='p guard';
try{
 guard();assert.deepEqual(process.argv.slice(2),['--layer','p']);const s=perfTarget();
 assert.equal(sql(s.DB_URL,"select to_regnamespace('ai_create') is null",{readonly:true}).trim(),'t','FRESH_P_REQUIRED');
 const db=text=>sql(s.DB_URL,text);
 step='synthetic local auth';const f=await fixture(s,'p'),actor=f.owner;
 db(`begin;select set_config('app_upgrade.owner_user_id',${q(actor.user)},true);${readFileSync('supabase/production/legacy_bridge.sql','utf8')}commit;`);
 const apply=name=>db(readFileSync(`supabase/production/ai/${name}.sql`,'utf8'));
 for(const name of ['01_ai_connect','02_ai_confirmations','03_ai_drafts','04_ai_create','05_ai_expense'])apply(name);
 db("notify pgrst,'reload schema'");
 const call=async(name,args)=>{
  for(let i=0;i<30;i++){
   const r=await rpc(s,actor,name,args),v=await r.json();
   if(v?.code==='PGRST202'){await new Promise(resolve=>setTimeout(resolve,150));continue;}
   assert.equal(r.status,200,`${name}: HTTP ${r.status} code=${/^[A-Z0-9_]+$/.test(v?.code)?v.code:'REDACTED'}`);return v;
  }throw new Error('SCHEMA_CACHE_TIMEOUT');
 };
 const grant=randomUUID(),client=randomUUID();
 db(`insert into ai_connect.clients(id,name,redirect_uris) values(${q(client)},'合成',array['https://example.test/callback']);insert into ai_connect.grants(id,client_id,user_id,member_id,trip_ids,operations,resource,grant_mode) values(${q(grant)},${q(client)},${q(actor.user)},${q(actor.member)},'{}',array['create_trip','add_flight','add_lodging'],'https://example.test/api/mcp','accessible');`);
 const air=(date,from,to)=>({flightNumber:'ZZ101',departure:{airport:from,date,time:'09:00',timezone:from==='TPE'?'Asia/Taipei':'Asia/Seoul'},arrival:{airport:to,date,time:'12:00',timezone:to==='TPE'?'Asia/Taipei':'Asia/Seoul'},status:'tentative'});
 const trips=[];
 step='04/05 real PostgREST creation';
 for(let i=0;i<2;i++){
  const input={requestId:randomUUID(),name:'合成旅程',startDate:'2035-01-16',endDate:'2035-01-20',timezone:'Asia/Seoul',flights:[air('2035-01-16','TPE','ICN'),air('2035-01-20','ICN','TPE')],lodgings:[{name:'合成住宿 é é 😀',address:'合成街'.repeat(60),checkIn:'2035-01-16',checkOut:'2035-01-20',timezone:'Asia/Seoul',status:'tentative',url:'https://www.booking.com/hotel/kr/synthetic.html?aid=123&utm_source=local'}]};
  const p=await call('ai_create_proposal',{p_action:'prepare',p_grant:grant,p_operation:'create_trip',p_input:input});
  const r=await call('ai_create_proposal',{p_action:'confirm',p_id:p.id,p_grant:grant,p_hash:p.hash,p_version:p.version,p_group:f.group});const trip=r.result.tripId;trips.push(trip);
  assert.equal(sql(s.DB_URL,`select count(*) from trip_participants where trip_id=${q(trip)}`,{readonly:true}).trim(),'1');
  db(`update flight_segments set dep_local=dep_local::date+time '09:00:37.123456+08:00',arr_local=arr_local::date+time '12:00:59+09:00',dep_terminal=null where trip_id=${q(trip)};update lodging_stays set total_price_minor=9007199254740993,currency='KRW',free_cancel_until='2035-01-15T12:34:56+09:00',notes=null where trip_id=${q(trip)};`);
 }
 console.log('PASS HTTP_04_05_CREATE_TWO_TRIPS_SINGLE_PARTICIPANT');
 for(const name of ['06_travel_mates','07_unified_ai','08_shared_bookings'])apply(name);
 db("notify pgrst,'reload schema'");
 const counts=trip=>JSON.parse(sql(s.DB_URL,`select jsonb_build_object('items',(select count(*) from app_mates.items where trip_id=${q(trip)}),'history',(select count(*) from app_mates.history where trip_id=${q(trip)}),'receipts',(select count(*) from app_mates.tidy_receipts where trip_id=${q(trip)}))`,{readonly:true}));
 step='08 exact HTTP JSON round trip';
 const p=await call('app_mates_tidy_preview',{p_trip:trips[0]});assert.equal(p.length,3);assert.deepEqual(counts(trips[0]),{items:0,history:0,receipts:0});
 assert.equal((await call('app_mates_tidy',{p_trip:trips[0],p_preview:JSON.parse(JSON.stringify(p)),p_request:randomUUID()})).item_ids.length,3);
 assert.deepEqual(counts(trips[0]),{items:3,history:3,receipts:1});console.log('PASS HTTP_08_JSON_ROUNDTRIP_COMMIT_3_3_1');
 step='09 API digest round trip';apply('09_mates_tidy_fix');
 // Wait for the new PostgREST schema, then exercise the actual UI API transport.
 await call('app_mates_tidy_preview_v2',{p_trip:trips[1]});
 const api=createMatesApi({rpc:async(name,args)=>{const r=await rpc(s,actor,name,args),v=await r.json();return r.ok?{data:v,error:null}:{data:null,error:v};}}),op=captureSessionOperation();
 const p2=await api.tidyPreview(trips[1],op),req=randomUUID();assert.equal(p2.rows.length,3);
 p2.rows[0].summary.extra='synthetic display metadata';
 const result=await api.tidy(trips[1],p2,req,op);assert.equal(result.item_ids.length,3);assert.deepEqual(await api.tidy(trips[1],p2,req,op),result);
 assert.deepEqual(counts(trips[1]),{items:3,history:3,receipts:1});console.log('PASS HTTP_09_ACTUAL_UI_API_TOKEN_COMMIT_AND_REPLAY_3_3_1');
}catch{console.error('FAIL LOCAL_P_TIDY_ROUNDTRIP step='+step);process.exitCode=1;}
