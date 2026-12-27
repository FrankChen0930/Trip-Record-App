/** Streaming auto_explain summary; no raw plans/rows retained. Coordinator-only exact disposable p. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { perfArgs, perfTarget, functionSnapshot } from '../local/perf-sql.mjs';
import { instance, sql, toolEnv } from '../local/common.mjs';
import { literal } from '../local/verify-support.mjs';
import { loadSeed, dataSnapshot } from './real-fixture.mjs';
import { proveRealReviewed } from './oracle-read.mjs';
import { manifest, switchSQL, planCounts, rlsSnapshotSQL } from './ab-read-sql.mjs';
const normalize=s=>s.replace(/--[^\n]*/g,'').trim().replace(/;$/,'').replace(/\s+/g,' ').toLowerCase();
export function traceAccumulator(helpers) {
 const calls=Object.fromEntries(helpers.map(h=>[h.name,0]));
 const bodies=new Map(helpers.map(h=>[normalize(h.body),h.name]));
 const counts={candidate_scans:0,candidate_rows:0,shared_hit_blocks:0,shared_read_blocks:0};
 let statements=0;
 return {calls,counts,accept(document) {
  const d=Array.isArray(document)?document[0]:document;
  assert.ok(d.Plan && typeof d['Query Text']==='string','AUTO_EXPLAIN_SHAPE');statements++;
  const query=normalize(d['Query Text']);
  const name=bodies.get(query);if(name)calls[name]++;
  // Restrict buffers to the candidate aggregate roots, never sum inclusive helper plans.
  if(query.includes('jsonb_agg')&&query.includes('from public.trip_bucket_list c')&&!query.includes('app_import.changes')) {
   const c=planCounts(d.Plan);for(const key of Object.keys(counts))counts[key]+=c[key]??0;
  }
 },finish() {assert.ok(statements>0,'NO_NESTED_TRACE');return {statements,...counts,calls};}};
}
async function trace(input,helpers) {
 const child=spawn('docker',['exec','-i','--user','postgres','supabase_db_trip-record-local-p','psql','-X','--no-password','-qAt','-v','ON_ERROR_STOP=1','-h','/var/run/postgresql','-p','5432','-U','supabase_admin','-d','postgres','-f','-'],{env:toolEnv(),stdio:['pipe','pipe','pipe']});
 const acc=traceAccumulator(helpers);
 let buffer='',bytes=0,failure;
 const fail=message=>{failure??=new Error(message);child.kill();};
 const consume=line=>{
  bytes+=Buffer.byteLength(line);if(bytes>256*1024*1024)return fail('TRACE_BYTE_LIMIT');
  if(/^ERROR:|^FATAL:/.test(line))return fail('TRACE_SQL_FAILED');
  if(!buffer) {if(line.trim()==='{')buffer='{';return;}
  buffer+='\n'+line;
  if(buffer.length>1024*1024)return fail('TRACE_PLAN_LIMIT');
  if(line.trim()!=='}')return;
  let parsed;try{parsed=JSON.parse(buffer);}catch{return;}
  buffer='';try{acc.accept(parsed);}catch{return fail('TRACE_PARSE_FAILED');}
 };
 const lines=createInterface({input:child.stderr});lines.on('line',consume);
 child.stdout.on('data',chunk=>{if(chunk.length>1024*1024)fail('TRACE_STDOUT_LIMIT');});
 const timer=setTimeout(()=>fail('TRACE_PROCESS_LIMIT'),30000);
 try {
  const done=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>resolve(code));});
  child.stdin.on('error',()=>{});child.stdin.end(input);
  const code=await done;
  if(failure)throw failure;
  assert.equal(code,0,'TRACE_CHILD_FAILED');assert.equal(buffer,'','TRACE_INCOMPLETE');
  return acc.finish();
 } finally {clearTimeout(timer);lines.close();}
}
async function main() {
 perfArgs(process.argv.slice(2),['run']);
 const s=perfTarget(),seed=loadSeed(s),baseline=JSON.parse(readFileSync(join(instance('p').directory,'phase4b/reviewed.json')));
 const policies=sql(s.DB_URL,rlsSnapshotSQL,{readonly:true});
 assert.deepEqual(functionSnapshot(s),baseline,'REVIEWED_START_REQUIRED');proveRealReviewed(s);
 const helpers=JSON.parse(sql(s.DB_URL,`select json_agg(json_build_object('name',p.oid::regprocedure::text,'body',p.prosrc))
 from pg_proc p where p.oid=any(array['public.app_current_member_id()','public.app_is_active_member()',
 'public.app_trip_role(uuid)','public.app_trip_writable(uuid)','app_import.allowed(uuid)']::regprocedure[]);`,{readonly:true}));
 console.log('engine,size,actor,variant,iteration,phase,candidate_scans,candidate_rows,shared_hit_blocks,shared_read_blocks,helper,calls,nested_statements');
 try {
  for(const size of [5,50,200]) {
   const f=seed.fixtures.find(f=>f.size===size);
   assert.deepEqual(dataSnapshot(s,f.trip),f.baseline);
   for(let iteration=0;iteration<4;iteration++) {
    const variant=iteration%2?'B':'A';
    if(iteration)sql(s.DB_URL,switchSQL(variant==='B'?'apply':'rollback',baseline));
    for(const [actor,a] of [[1,f.owner],[2,f.member]]) {
     const claims=literal(JSON.stringify({sub:a.user,role:'authenticated'}));
     const input=`load 'auto_explain';
set client_min_messages=notice;
set auto_explain.log_level=notice;
set auto_explain.log_format=json;
set auto_explain.log_min_duration=0;
set auto_explain.log_nested_statements=on;
set auto_explain.log_analyze=on;
set auto_explain.log_buffers=on;
set auto_explain.log_timing=off;
begin;
set local role authenticated;
set local statement_timeout='8s';
select set_config('request.jwt.claims',${claims},true) is not null;
select length(public.app_import_read(${literal(f.trip)})::text);
rollback;
`;
     const r=await trace(input,helpers);
     assert.equal(r.candidate_scans,variant==='A'?2:1,'TRACE_SCAN_HYPOTHESIS');
     for(const [helper,calls] of Object.entries(r.calls)) {
      assert.ok(calls>0,'HELPER_TRACE_MISSING: '+helper);
      console.log(['PG17',size,actor,variant,iteration,'auto_explain',r.candidate_scans,r.candidate_rows,r.shared_hit_blocks,r.shared_read_blocks,helper,calls,r.statements].join(','));
     }
    }
   }
   // End each size at reviewed; next size starts A without another rollback.
   sql(s.DB_URL,switchSQL('rollback',baseline));
  }
 } finally {
  const digest=sql(s.DB_URL,"select md5(prosrc) from pg_proc where oid='app_import_read(uuid)'::regprocedure;",{readonly:true}).trim();
  if(digest===manifest.candidate_md5)sql(s.DB_URL,switchSQL('rollback',baseline));
  assert.deepEqual(functionSnapshot(s),baseline);
  assert.equal(sql(s.DB_URL,rlsSnapshotSQL,{readonly:true}),policies);
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
