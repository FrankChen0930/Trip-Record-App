/** Real PostgreSQL/PostgREST only; all user RPCs use anon + GoTrue password JWT. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { withPerfLock } from '../local/perf-lock.mjs';
import { request, sql } from '../local/common.mjs';
import { attempt, failureFields, sanitizedMessage, perfEntry } from '../local/perf-results.mjs';
import { perfArgs, perfTarget, perfSql, functionSnapshot } from '../local/perf-sql.mjs';
import { candidateFixture, dataSnapshot, loadSeed, resumeActor, reply, seedPerf, clearPreviews } from './real-fixture.mjs';
import { adaptCandidateReply } from '../../lib/import/ai-candidates.ts';
import { ImportService } from '../../lib/import/service.ts';
import { SupabaseImportAuthorizer, SupabaseImportRepository, importRpc } from '../../lib/import/supabase.ts';

export function summary(rows) {
 const successful=rows.filter(r=>r.outcome==='success');
 const ok=successful.map(r=>r.real_pg_ms).filter(Number.isFinite).sort((a,b)=>a-b);
 return {success:successful.length,timeout:rows.filter(r=>r.outcome==='timeout').length,failed:rows.filter(r=>r.outcome==='failure').length,
  median_ms:ok.length?(ok[Math.floor((ok.length-1)/2)]+ok[Math.ceil((ok.length-1)/2)])/2:null,max_ms:ok.length?ok.at(-1):null};
}
export function timedClient(s,actor,record=()=>{}) {
 return {rpc:async(name,args)=>{
  const start=performance.now();let recorded=false;
  try {
   const r=await request(s.API_URL,`/rest/v1/rpc/${name}`,s.ANON_KEY,{method:'POST',body:args,token:actor.session.access_token});
   const body=await r.text(),response_bytes=Buffer.byteLength(body);
   const data=r.status===204?null:JSON.parse(body);
   const outcome=r.ok?'success':data.code==='57014'?'timeout':'failure';
   record({step:name,outcome,response_bytes,real_pg_ms:r.ok?+(performance.now()-start).toFixed(3):null,pglite_ms:null,error_code:r.ok?'':data.code??'HTTP_'+r.status,error_message:r.ok?'':sanitizedMessage(data.message),
    // Internal read duration is included in prepare/apply, never fabricated separately.
    explicit_read_count:name==='app_import_read'?1:0,internal_read_upper_bound:['app_import_prepare','app_import_apply'].includes(name)?1:0});
   recorded=true;
   if(!r.ok) throw Object.assign(new Error(data.message??'LOCAL_PERF_RPC'),{code:data.code??'HTTP_'+r.status});
   return {data,error:null};
  } catch(error) {
   if(!recorded) record({step:name,...failureFields(error),explicit_read_count:name==='app_import_read'?1:0,internal_read_upper_bound:['app_import_prepare','app_import_apply'].includes(name)?1:0});
   throw error;
  }
 }};
}
// Successful fresh-fixture paths: direct read=1; prepare snapshot check=1 (phase3
// 20261226000500:151); first apply snapshot check=1 (phase4 20261226000800:31).
// Apply's already-applied hash returns before that check (0 reads): not profiled here.
const profileReadCounts={app_import_read:1,app_import_prepare:1,app_import_apply:1};
export function profiledClient(s,client,record,{readStats,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}) {
 const stats=readStats??(()=>JSON.parse(sql(s.DB_URL,"select json_build_object('calls',coalesce((select calls from pg_stat_user_functions where funcid='app_import_read(uuid)'::regprocedure),0),'ms',coalesce((select total_time from pg_stat_user_functions where funcid='app_import_read(uuid)'::regprocedure),0));",{readonly:true})));
 return {rpc:async(name,args)=>{
  if(!Object.hasOwn(profileReadCounts,name)) return client.rpc(name,args);
  const expected=profileReadCounts[name];
  const before=stats();let result;
  try {result=await client.rpc(name,args);}
  catch(error) {record({step:'read_inside_'+name,...failureFields(error),observed_read_count:null});throw error;}
  if(result.error) return result;
  // Pooled PostgREST backends can stay idle until PGSTAT_IDLE_INTERVAL (10s).
  // Poll for 25s, outside RPC timers; a partial delta must reach the SQL path's count.
  let after;
  for(let n=0;n<=250;n++) {
   after=stats();
   const count=after.calls-before.calls;
   if(count>=expected||count<0||n===250)break;
   await pause(100);
  }
  const count=after.calls-before.calls,valid=count===expected;
  record({step:'read_inside_'+name,outcome:valid?'success':'failure',real_pg_ms:valid?after.ms-before.ms:null,pglite_ms:null,
   error_code:valid?'':'FUNCTION_STATS_MISSING_OR_CONCURRENT',explicit_read_count:0,observed_read_count:count,internal_read_upper_bound:name==='app_import_read'?0:expected});
  assert.equal(count,expected,'LOCAL_PERF_FUNCTION_STATS_MISSING_OR_CONCURRENT');
  return result;
 }};
}
export function serviceFor(s,actor,trip,record,profile=false) {
 const transport=timedClient(s,actor,record),client=profile?profiledClient(s,transport,record):transport,target={type:'trip',id:trip},who={id:actor.member};
 const service=new ImportService(new SupabaseImportRepository(client,target),new SupabaseImportAuthorizer(client,who.id),{now:()=>new Date().toISOString()},{next:randomUUID});
 return {client,service,who};
}
export async function previewFor(s,actor,trip,record,profile=false) {
 const ctx=serviceFor(s,actor,trip,record,profile),req=adaptCandidateReply(reply(),trip,{requestId:randomUUID(),pastedOn:'2026-12-27'});
 const {preview}=await ctx.service.previewWithHistory(ctx.who,JSON.stringify(req));
 await importRpc(ctx.client,'app_import_prepare',{p_trip:trip,p_preview:preview});
 assert.equal(preview.items.length,11);assert.ok(preview.confirmableRefs.length>=3);
 return {...ctx,req,preview};
}
const output='test-results/p4a1';
export const csvCell = value => '"'+String(value??'').replaceAll('"','""')+'"';
export function groupedSummary(rows) {
 const groups=[...new Set(rows.map(r=>`${r.size}/${r.step}/${r.warm}`))];
 return groups.map(key=>{
  const group=rows.filter(r=>`${r.size}/${r.step}/${r.warm}`===key),{size,step,warm}=group[0];
  return {key,size,step,warm,...summary(group)};
 });
}
export function saveRows(label,rows,directory=output) {
 mkdirSync(directory,{recursive:true});
 const columns=['engine','label','size','run','warm','step','outcome','real_pg_ms','pglite_ms','error_code','error_message','explicit_read_count','internal_read_upper_bound','observed_read_count'];
 const cell=csvCell;
 writeFileSync(join(directory,`${label}.csv`),columns.join(',')+'\n'+rows.map(r=>columns.map(c=>cell(r[c])).join(',')).join('\n')+'\n');
 const summaries=groupedSummary(rows);
 writeFileSync(join(directory,`${label}.summary.json`),JSON.stringify({engine:'real PostgreSQL 17 + PostgREST',sizes:[...new Set(rows.map(r=>r.size))].map(size=>({size,steps:summaries.filter(r=>r.size===size)})),summaries},null,2)+'\n');
}
export async function bench(label,deps={}) {
 const {perfTarget:target=perfTarget,loadSeed:seedFor=loadSeed,dataSnapshot:snapshot=dataSnapshot,resumeActor:resume=resumeActor,
  candidateFixture:fixture=candidateFixture,clearPreviews:clear=clearPreviews,previewFor:preview=previewFor,timedClient:clientFor=timedClient,saveRows:save=saveRows}=deps;
 const s=target(),seed=seedFor(s),rows=[];
 for(const f of seed.fixtures) {
  assert.deepEqual(snapshot(s,f.trip),f.baseline,'LOCAL_PERF_READ_SEED_CHANGED');
  const actor=await resume(s,f.owner);
  for(let run=0;run<6;run++) {
   const base={engine:'real PostgreSQL 17 + PostgREST',label,size:f.size,run,warm:run>0};
   const record=r=>rows.push({...base,...r});
   // Read and preview measure the same unchanged read fixture every run.
   const client=clientFor(s,actor,record);
   await attempt(record,'explicit_read',()=>importRpc(client,'app_import_read',{p_trip:f.trip}));
   await attempt(record,'preview_service_and_prepare',async()=>{
    const start=performance.now();
    await preview(s,actor,f.trip,record);
    const elapsed=+(performance.now()-start).toFixed(3);
    assert.deepEqual(snapshot(s,f.trip),f.baseline,'LOCAL_PERF_PREVIEW_MUTATED_DATA');
    record({step:'preview_service_and_prepare',outcome:'success',real_pg_ms:elapsed});
   });
   clear(s,f.trip,actor); // Outside timers; restore the same owned prepare state every run.
   // Equivalent, separate trip copy per write run; never change the read seed.
   const copy=await fixture(s,f.size);
   try {await attempt(record,'confirm_service',async()=>{
    const p=await preview(s,copy.owner,copy.trip,record),start=performance.now();
    const receipt=await p.service.apply(p.who,p.preview,p.preview.confirmableRefs.slice(0,3),p.preview.hash);
    const elapsed=+(performance.now()-start).toFixed(3);
    assert.equal(receipt.createdIds.length,3);assert.equal(snapshot(s,copy.trip).candidates.length,f.size+3);
    record({step:'confirm_service',outcome:'success',real_pg_ms:elapsed});
   });}
   finally {await copy.cleanup();}
   save(label,rows); // Partial evidence survives a later fatal setup error.
  }
 }
 save(label,rows);
 console.table(groupedSummary(rows));
 const {success,timeout,failed}=summary(rows);
 console.log(`LOCAL_PERF_BENCH ${label} success=${success} timeout=${timeout} failure=${failed}`);
 if(rows.some(r=>r.outcome!=='success')) process.exitCode=1;
 return rows;
}
// A baseline entry belongs to one exact seed trip and actor; timings are never compared.
export function compareRead(row,original,optimized,label) {
 const key=r=>r.trip===row.trip&&r.size===row.size&&r.actor===row.actor;
 const base=original.find(key);assert.ok(base,'LOCAL_PERF_READ_BASELINE_MISSING');
 if(base.outcome==='success') {
  assert.equal(row.outcome,'success','LOCAL_PERF_READ_EXPECTED_SUCCESS');
  assert.deepEqual(row.result,base.result,'LOCAL_PERF_READ_MISMATCH');return 'equal_original';
 }
 assert.equal(base.outcome,'timeout','LOCAL_PERF_ORIGINAL_READ_FAILED');
 if(['restored','verify'].includes(label)&&row.outcome==='timeout') return 'restored_timeout';
 assert.equal(row.outcome,'success','LOCAL_PERF_READ_EXPECTED_SUCCESS');
 const first=optimized.find(key);
 if(first) {assert.deepEqual(row.result,first.result,'LOCAL_PERF_READ_OPTIMIZED_MISMATCH');return 'equal_optimized_baseline';}
 assert.equal(label,'optimized','LOCAL_PERF_OPTIMIZED_BASELINE_MISSING');
 optimized.push({trip:row.trip,size:row.size,actor:row.actor,result:row.result});
 return 'optimized_first_success';
}
export async function verifyReads(label,deps={}) {
 const {perfTarget:target=perfTarget,loadSeed:seedFor=loadSeed,dataSnapshot:snapshot=dataSnapshot,resumeActor:resume=resumeActor,
  timedClient:clientFor=timedClient,functionSnapshot:functions=functionSnapshot,directory=output}=deps;
 const s=target(),seed=seedFor(s),reads=[];
 mkdirSync(directory,{recursive:true});
 const originalFile=join(directory,'read-original.json'),optimizedFile=join(directory,'read-optimized-baseline.json');
 if(label==='original'&&existsSync(originalFile)) throw new Error('LOCAL_PERF_ORIGINAL_BASELINE_EXISTS');
 const original=label==='original'?[]:JSON.parse(readFileSync(originalFile,'utf8'));
 const optimized=existsSync(optimizedFile)?JSON.parse(readFileSync(optimizedFile,'utf8')):[];
 const optimizedCount=optimized.length;
 for(const f of seed.fixtures) {
  assert.deepEqual(snapshot(s,f.trip),f.baseline,'LOCAL_PERF_READ_SEED_CHANGED');
  for(const [who,actorName] of [['owner','organizer'],['member','member']]) {
   const row={trip:f.trip,size:f.size,actor:actorName,step:'app_import_read'};
   try {
    const actor=await resume(s,f[who]),client=clientFor(s,actor),start=performance.now();
    row.result=await importRpc(client,'app_import_read',{p_trip:f.trip});
    Object.assign(row,{outcome:'success',real_pg_ms:+(performance.now()-start).toFixed(3),error_code:''});
   } catch(error) {Object.assign(row,failureFields(error));}
   if(label==='original') row.comparison=row.outcome==='success'?'original_json':row.outcome;
   else {
    try {row.comparison=compareRead(row,original,optimized,label);}
    catch(error) {row.comparison='failure';row.comparison_error=sanitizedMessage(error.message);}
   }
   reads.push(row);
  }
 }
 // Original is the measured outcome artifact AND the immutable equality baseline.
 writeFileSync(join(directory,`read-${label}.json`),JSON.stringify(reads,null,2)+'\n',label==='original'?{flag:'wx'}:{});
 const columns=['size','actor','outcome','real_pg_ms','error_code','error_message','comparison','comparison_error'];
 writeFileSync(join(directory,`read-${label}.csv`),columns.join(',')+'\n'+reads.map(r=>columns.map(c=>csvCell(r[c])).join(',')).join('\n')+'\n');
 if(optimized.length>optimizedCount) writeFileSync(optimizedFile,JSON.stringify(optimized,null,2)+'\n',{flag:'wx'});
 writeFileSync(join(directory,`functions-${label}.json`),JSON.stringify(functions(s),null,2)+'\n');
 console.table(reads.map(({size,actor,outcome,real_pg_ms,error_code,comparison})=>({size,actor,outcome,elapsed_ms:real_pg_ms,error_code,comparison})));
 const failed=reads.some(r=>r.outcome==='failure'||r.comparison==='failure');
 console.log(`${failed?'FAIL':'LOCAL_PERF_READS'} ${label} reads=${reads.length} success=${reads.filter(r=>r.outcome==='success').length} timeout=${reads.filter(r=>r.outcome==='timeout').length} comparison_failure=${reads.filter(r=>r.comparison==='failure').length}`);
 if(failed||reads.some(r=>r.outcome==='timeout')) process.exitCode=1;
 return reads;
}
export async function profileBench(label,deps={}) {
 const {perfTarget:target=perfTarget,loadSeed:seedFor=loadSeed,dataSnapshot:snapshot=dataSnapshot,resumeActor:resume=resumeActor,candidateFixture:fixture=candidateFixture,
  clearPreviews:clear=clearPreviews,previewFor:preview=previewFor,saveRows:save=saveRows,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),sql:query=sql}=deps;
 const s=target(),rows=[];
 // Let stats from the preceding unprofiled pass flush before taking the baseline.
 await pause(25000);
 if(query(s.DB_URL,"show track_functions;",{readonly:true}).trim()!=='pl') throw new Error('LOCAL_PERF_TRACK_FUNCTIONS_REQUIRED');
 for(const f of seedFor(s).fixtures) {
  assert.deepEqual(snapshot(s,f.trip),f.baseline,'LOCAL_PERF_READ_SEED_CHANGED');
  const actor=await resume(s,f.owner);
  for(let run=0;run<6;run++) {
   const record=r=>rows.push({engine:'real PostgreSQL function statistics (separate profiling pass)',label,size:f.size,run,warm:run>0,...r});
   const copy=await fixture(s,f.size);
   try {
    await attempt(record,'profile_preview',async()=>{
     await preview(s,actor,f.trip,record,true);
     assert.deepEqual(snapshot(s,f.trip),f.baseline,'LOCAL_PERF_PREVIEW_MUTATED_DATA');
     record({step:'profile_preview',outcome:'success',real_pg_ms:null});
    });
    await attempt(record,'profile_confirm',async()=>{
    const p=await preview(s,copy.owner,copy.trip,record,true);
    const receipt=await p.service.apply(p.who,p.preview,p.preview.confirmableRefs.slice(0,3),p.preview.hash);
    assert.equal(receipt.createdIds.length,3);assert.equal(snapshot(s,copy.trip).candidates.length,f.size+3);
    record({step:'profile_confirm',outcome:'success',real_pg_ms:null});
    });
   } finally {save(label,rows);clear(s,f.trip,actor);await copy.cleanup();}
  }
 }
 console.table(groupedSummary(rows));
 console.log('LOCAL_PERF_PROFILE reads='+rows.filter(r=>r.step.startsWith('read_inside_')).length);
 if(rows.some(r=>r.outcome!=='success')) process.exitCode=1;
 return rows;
}
export async function main(args=process.argv.slice(2)) {
 const o=perfArgs(args,['seed','original','optimized','restored','reapplied','sequence','verify','profile-original','profile-optimized','profile-restored','profile-reapplied']);
 if(o.command==='seed') return seedPerf();
 if(o.command.startsWith('profile-')) return profileBench(o.command);
 if(o.command==='verify') return verifyReads('verify');
 if(o.command==='sequence') {
  for(const [label,change] of [['original',null],['optimized','apply'],['restored','rollback'],['reapplied','apply']]) {
   if(change) perfSql({...o,command:change});
   const reads=await verifyReads(label),rows=await bench(label);
   if(reads.some(r=>r.comparison==='failure'||r.outcome==='failure')||rows.some(r=>r.outcome==='failure')||(['optimized','reapplied'].includes(label)&&[...reads,...rows].some(r=>r.outcome==='timeout'))) throw new Error('LOCAL_PERF_SEQUENCE_STOPPED');
  }
  return;
 }
 await verifyReads(o.command);await bench(o.command);
}
perfEntry({url:import.meta.url,run:()=>withPerfLock(()=>main())});
