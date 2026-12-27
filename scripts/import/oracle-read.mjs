/** Independent known-seed oracle. Never derives expected places/records from RPC output. */
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { sql } from '../local/common.mjs';
import { perfArgs, perfTarget } from '../local/perf-sql.mjs';
import { perfEntry } from '../local/perf-results.mjs';
import { literal as q } from '../local/verify-support.mjs';
import { candidateFixture, dataSnapshot, loadSeed, resumeActor } from './real-fixture.mjs';
import { timedClient } from './bench-real.mjs';
import { importRpc } from '../../lib/import/supabase.ts';

const fields = ['name_zh','name_local','name_en','branch','category','address','country','city','district','description','url','lat','lng','timezone','map_ids','official_branch_id','estimated_cost','hours','reservation_required','website','tags','intent'];
export function seedOracle({rows,version,excluded=[],unknown=[],records=[]}) {
 const excludedSet=new Set(excluded),unknownSet=new Set(unknown);
 return {version,places:rows.filter(r=>!excludedSet.has(r.id)).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(row=>{
  const match=/^合成既有候選 ([1-9][0-9]*)$/.exec(row.title);
  assert.ok(match,'ORACLE_SEED_TITLE');const n=Number(match[1]);
  const currency=[ 'KRW','KRW','JPY','TWD' ][n%4];
  const values={name_zh:`合成既有候選 ${n}`,category:'attraction',address:null,description:null,url:null,lat:null,lng:null,intent:'discuss',map_ids:{google:`synthetic-${n}`}};
  if(!unknownSet.has(row.id)) values.estimated_cost={amount_minor:String((n%5===0?0:n*10)*(currency==='TWD'?100:1)),currency};
  return {id:row.id,name:values.name_zh,address:null,mapIds:values.map_ids,officialBranchId:null,
   fields:Object.fromEntries(fields.map(k=>[k,{value:values[k]??null,state:k==='estimated_cost'&&unknownSet.has(row.id)?'cleared':values[k]!=null?'value':'missing',locked:Object.hasOwn(values,k)?false:null}]))};
 }),records};
}
export function diffCounts(actual,expected,{forbiddenIds=[],forbiddenText=[]}={}) {
 const counts={shape:0,version:0,places:0,records:0,forbidden:0};
 counts.shape=Number(!isDeepStrictEqual(Object.keys(actual??{}).sort(),['places','records','version']));
 counts.version=Number(actual?.version!==expected.version);
 counts.places=Number(!isDeepStrictEqual(actual?.places,expected.places));
 counts.records=Number(!isDeepStrictEqual(actual?.records,expected.records));
 const text=JSON.stringify(actual);
 counts.forbidden=forbiddenIds.filter(id=>actual?.places?.some(p=>p.id===id)||actual?.records?.some(r=>r.id===id)).length+forbiddenText.filter(t=>text.includes(t)).length;
 return counts;
}
// Independent raw-table digest: deliberately does not call app_import_read or payload.
// PostgreSQL renders jsonb numeric scale and timestamps; hashing JS-parsed JSON would lose scale.
export function rawVersionSQL(trip,excluded=[]) {
 const fence=excluded.length?` and c.id not in (${excluded.map(q).join(',')})`:'';
 return `select md5(jsonb_build_array((select version from trips where id=${q(trip)}),
 (select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') from trip_bucket_list c where trip_id=${q(trip)} and deleted_at is null${fence}),
 (select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') from trip_memos c where trip_id=${q(trip)} and deleted_at is null),
 (select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') from trip_plans c where trip_id=${q(trip)}),
 (select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') from trip_itinerary c where trip_id=${q(trip)} and deleted_at is null))::text);`;
}
export function rawVersion(s,trip,excluded=[]) {return sql(s.DB_URL,rawVersionSQL(trip,excluded),{readonly:true}).trim();}

export function proveRealReviewed(s) {
 const m=JSON.parse(sql(s.DB_URL,`select row_to_json(m) from (${metadataSQL}) m;`,{readonly:true}));
 assert.equal(m.digest,'e47f7a2468fab08224dcfaf302bad3af');
 assert.equal(m.owner,'app_import_adapter');assert.equal(m.secdef,true);assert.deepEqual(m.config,['search_path=""']);
 assert.equal(m.anon,false);assert.equal(m.authenticated,true);assert.equal(m.public_execute,false);
 assert.equal(m.rolsuper,false);assert.equal(m.rolbypassrls,false);assert.equal(m.rolcanlogin,false);assert.equal(m.rolinherit,false);
}
const metadataSQL=`select md5(p.prosrc) digest,r.rolname owner,p.prosecdef secdef,p.proconfig config,
 r.rolsuper,r.rolbypassrls,r.rolcanlogin,r.rolinherit,
 has_function_privilege('anon',p.oid,'execute') anon,has_function_privilege('authenticated',p.oid,'execute') authenticated,
 exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) where grantee=0 and privilege_type='EXECUTE') public_execute
 from pg_proc p join pg_roles r on r.oid=p.proowner where p.oid='app_import_read(uuid)'::regprocedure`;
async function compareRoles(s,f,{excluded=[],unknown=[],records={},forbiddenText={}}={}) {
 const rows=f.baseline.candidates;
 assert.equal(rows.length,200,'ORACLE_200_REQUIRED');
 const version=rawVersion(s,f.trip,excluded);
 for(const role of ['owner','member']) {
  const actor=await resumeActor(s,f[role]);
  const actual=await importRpc(timedClient(s,actor),'app_import_read',{p_trip:f.trip});
  const expected=seedOracle({rows,version,excluded,unknown,records:records[role]??[]});
  const diff=diffCounts(actual,expected,{forbiddenIds:excluded,forbiddenText:forbiddenText[role]??[]});
  const pass=Object.values(diff).every(n=>n===0);
  console.log(`${pass?'PASS':'FAIL'} ORACLE_READ role=${role==='owner'?'organizer':role} ${Object.entries(diff).map(([k,v])=>`${k}=${v}`).join(' ')}`);
  if(!pass) process.exitCode=1;
 }
}
export async function oracleRead(o) {
 if(o.layer!=='p') throw new Error('LOCAL_PERF_LAYER_P_ONLY');
 const s=perfTarget();proveRealReviewed(s);
 const f=loadSeed(s).fixtures.find(f=>f.size===200);
 assert.deepEqual(dataSnapshot(s,f.trip),f.baseline,'ORACLE_SEED_CHANGED');
 await compareRoles(s,f);
 // Separate exact synthetic fixture; fixed perf seed remains untouched.
 const extra=await candidateFixture(s,200),baseline=dataSnapshot(s,extra.trip);
 const byN=n=>baseline.candidates.find(r=>r.title===`合成既有候選 ${n}`).id;
 const restricted=byN(198),deleted=byN(200),unknown=byN(199),target=byN(1),policy='oracle_'+randomUUID().replaceAll('-','');
 const records={},forbiddenText={owner:['oracle-private-member','oracle-member-note'],member:['oracle-private-owner']};
 try {
  sql(s.DB_URL,`create policy ${policy} on trip_bucket_list as restrictive for select to app_import_adapter using(id<>${q(restricted)});
   begin; insert into app_recycle.capabilities values(txid_current(),'trip_bucket_list',${q(deleted)});
   update trip_bucket_list set deleted_at=now() where id=${q(deleted)}; commit;
   update trip_bucket_list set price=null where id=${q(unknown)};
   insert into candidate_private_notes(trip_id,candidate_id,member_id,note) values(${q(extra.trip)},${q(target)},${q(extra.member.member)},'oracle-member-note');`);
  for(const role of ['owner','member']) {
   const batch=randomUUID();
   const items=[1,2].map(n=>({client_ref:`oracle-${n}`,kind:'candidate',payload:{name_zh:`合成既有候選 ${n}`},sources:[{title:`oracle-private-${role}-${n}`,visibility:'personal'}]}));
   sql(s.DB_URL,`insert into app_import.batches(id,actor,trip,request_id,content,receipt) values(${q(batch)},${q(extra[role].user)},${q(extra.trip)},${q(batch)},${q(JSON.stringify({items}))}::jsonb,'{}');`);
   records[role]=[];
   // Changes are deliberately reversed relative to content/UUID order: records must follow seq.
   for(const n of [2,1]) {
    const item=items[n-1],targetId=byN(n);
    sql(s.DB_URL,`insert into app_import.changes(batch,ref,kind,target,written_row) select ${q(batch)},${q(item.client_ref)},'candidate',id,to_jsonb(c) from trip_bucket_list c where id=${q(targetId)};`);
    records[role].push({id:targetId,kind:'candidate',payload:item.payload,sources:item.sources});
   }
  }
  await compareRoles(s,{...extra,baseline},{excluded:[restricted,deleted],unknown:[unknown],records,forbiddenText});
 } finally {
  sql(s.DB_URL,`drop policy if exists ${policy} on trip_bucket_list;`);
  // Retain fixture rows for coordinator inspection until disposable p teardown.
 }
}
perfEntry({url:import.meta.url,run:()=>oracleRead(perfArgs([...process.argv.slice(2),'run'],['run']))});
