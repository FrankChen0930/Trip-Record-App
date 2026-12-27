/** Real PostgreSQL/PostgREST only; all user RPCs use anon + GoTrue password JWT. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { entry, request, sql } from '../local/common.mjs';
import { perfArgs, perfTarget, perfSql, functionSnapshot } from '../local/perf-sql.mjs';
import { candidateFixture, dataSnapshot, loadSeed, resumeActor, reply, seedPerf, clearPreviews } from './real-fixture.mjs';
import { adaptCandidateReply } from '../../lib/import/ai-candidates.ts';
import { ImportService } from '../../lib/import/service.ts';
import { SupabaseImportAuthorizer, SupabaseImportRepository, importRpc } from '../../lib/import/supabase.ts';

export function summary(rows) {
 const ok=rows.filter(r=>r.outcome==='success').map(r=>r.real_pg_ms).sort((a,b)=>a-b);
 return {success:ok.length,timeout:rows.filter(r=>r.outcome==='timeout').length,failed:rows.filter(r=>r.outcome==='failure').length,
  median_ms:ok.length?(ok[Math.floor((ok.length-1)/2)]+ok[Math.ceil((ok.length-1)/2)])/2:null,max_ms:ok.length?ok.at(-1):null};
}
export function timedClient(s,actor,record=()=>{}) {
 return {rpc:async(name,args)=>{
  const start=performance.now();
  try {
   const r=await request(s.API_URL,`/rest/v1/rpc/${name}`,s.ANON_KEY,{method:'POST',body:args,token:actor.session.access_token});
   const data=r.status===204?null:await r.json();
   const outcome=r.ok?'success':data.code==='57014'?'timeout':'failure';
   record({step:name,outcome,real_pg_ms:r.ok?+(performance.now()-start).toFixed(3):null,pglite_ms:null,error_code:r.ok?'':data.code??'HTTP_'+r.status,error_message:r.ok?'':data.message??'',
    // Internal read duration is included in prepare/apply, never fabricated separately.
    explicit_read_count:name==='app_import_read'?1:0,internal_read_upper_bound:['app_import_prepare','app_import_apply'].includes(name)?1:0});
   return {data:r.ok?data:null,error:r.ok?null:{message:data.message??'LOCAL_PERF_RPC'}};
  } catch(error) {
   record({step:name,outcome:error.name==='TimeoutError'?'timeout':'failure',real_pg_ms:null,pglite_ms:null,error_code:error.name,explicit_read_count:name==='app_import_read'?1:0,internal_read_upper_bound:['app_import_prepare','app_import_apply'].includes(name)?1:0});
   throw error;
  }
 }};
}
export function profiledClient(s,client,record,{readStats,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}) {
 const stats=readStats??(()=>JSON.parse(sql(s.DB_URL,"select json_build_object('calls',coalesce((select calls from pg_stat_user_functions where funcid='app_import_read(uuid)'::regprocedure),0),'ms',coalesce((select total_time from pg_stat_user_functions where funcid='app_import_read(uuid)'::regprocedure),0));",{readonly:true})));
 return {rpc:async(name,args)=>{
  if(!['app_import_read','app_import_prepare','app_import_apply'].includes(name)) return client.rpc(name,args);
  const before=stats(),result=await client.rpc(name,args);
  if(result.error) return result;
  let after;
  for(let n=0;n<40;n++) {
   after=stats();if(after.calls>before.calls)break;
   await pause(100);
  }
  const count=after.calls-before.calls;
  record({step:'read_inside_'+name,outcome:count===1?'success':'failure',real_pg_ms:count===1?after.ms-before.ms:null,pglite_ms:null,
   error_code:count===1?'':'FUNCTION_STATS_MISSING_OR_CONCURRENT',explicit_read_count:0,observed_read_count:count===1?1:null,internal_read_upper_bound:name==='app_import_read'?0:1});
  assert.equal(count,1,'LOCAL_PERF_FUNCTION_STATS_MISSING_OR_CONCURRENT');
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
export function saveRows(label,rows) {
 mkdirSync(output,{recursive:true});
 const columns=['engine','label','size','run','warm','step','outcome','real_pg_ms','pglite_ms','error_code','error_message','explicit_read_count','internal_read_upper_bound','observed_read_count'];
 const cell=csvCell;
 writeFileSync(join(output,`${label}.csv`),columns.join(',')+'\n'+rows.map(r=>columns.map(c=>cell(r[c])).join(',')).join('\n')+'\n');
 const groups=[...new Set(rows.map(r=>`${r.size}/${r.step}/${r.warm}`))];
 const summaries=groups.map(key=>({key,...summary(rows.filter(r=>`${r.size}/${r.step}/${r.warm}`===key))}));
 writeFileSync(join(output,`${label}.summary.json`),JSON.stringify({engine:'real PostgreSQL 17 + PostgREST',summaries},null,2)+'\n');
}
export async function bench(label) {
 const s=perfTarget(),seed=loadSeed(s),rows=[];
 for(const f of seed.fixtures) {
  assert.deepEqual(dataSnapshot(s,f.trip),f.baseline,'LOCAL_PERF_READ_SEED_CHANGED');
  const actor=await resumeActor(s,f.owner);
  for(let run=0;run<6;run++) {
   const base={engine:'real PostgreSQL 17 + PostgREST',label,size:f.size,run,warm:run>0};
   const record=r=>rows.push({...base,...r});
   // Read and preview measure the same unchanged read fixture every run.
   const client=timedClient(s,actor,record);
   try {
    await importRpc(client,'app_import_read',{p_trip:f.trip});
    const start=performance.now();
    await previewFor(s,actor,f.trip,record);
    record({step:'preview_service_and_prepare',outcome:'success',real_pg_ms:+(performance.now()-start).toFixed(3)});
    assert.deepEqual(dataSnapshot(s,f.trip),f.baseline,'LOCAL_PERF_PREVIEW_MUTATED_DATA');
   } catch(error) {record({step:'preview_service_and_prepare',outcome:/timeout/.test(error.message)||error.name==='TimeoutError'?'timeout':'failure',real_pg_ms:null,error_code:'SEE_RPC_STEP'});}
   clearPreviews(s,f.trip,actor); // Outside timers; restore the same owned prepare state every run.
   // Equivalent, separate trip copy per write run; never change the read seed.
   const copy=await candidateFixture(s,f.size);
   try {
    const p=await previewFor(s,copy.owner,copy.trip,record),start=performance.now();
    const receipt=await p.service.apply(p.who,p.preview,p.preview.confirmableRefs.slice(0,3),p.preview.hash);
    record({step:'confirm_service',outcome:'success',real_pg_ms:+(performance.now()-start).toFixed(3)});
    assert.equal(receipt.createdIds.length,3);assert.equal(dataSnapshot(s,copy.trip).candidates.length,f.size+3);
   } catch(error) {record({step:'confirm_service',outcome:/timeout/.test(error.message)||error.name==='TimeoutError'?'timeout':'failure',real_pg_ms:null,error_code:'SEE_RPC_STEP'});}
   finally {await copy.cleanup();}
   saveRows(label,rows); // Partial evidence survives a later fatal setup error.
  }
 }
 saveRows(label,rows);
 console.log(`LOCAL_PERF_BENCH ${label} ${JSON.stringify(summary(rows))}`);
 if(rows.some(r=>r.outcome!=='success')) process.exitCode=1;
 return rows;
}
export async function verifyReads(label) {
 const s=perfTarget(),seed=loadSeed(s),reads=[];
 for(const f of seed.fixtures) {
  assert.deepEqual(dataSnapshot(s,f.trip),f.baseline);
  for(const who of ['owner','member']) {
   const actor=await resumeActor(s,f[who]),client=timedClient(s,actor);
   reads.push({trip:f.trip,who,result:await importRpc(client,'app_import_read',{p_trip:f.trip})});
  }
 }
 mkdirSync(output,{recursive:true});
 const original=join(output,'read-original.json');
 if(label==='original') writeFileSync(original,JSON.stringify(reads,null,2)+'\n',{flag:'wx'});
 else assert.deepEqual(reads,JSON.parse(readFileSync(original,'utf8')));
 writeFileSync(join(output,`functions-${label}.json`),JSON.stringify(functionSnapshot(s),null,2)+'\n');
 console.log(`PASS LOCAL_PERF_EQUAL_${label.toUpperCase()} reads=${reads.length}`);
}
export async function profileBench(label) {
 const s=perfTarget(),rows=[];
 // Let stats from the preceding unprofiled pass flush before taking the baseline.
 await new Promise(resolve=>setTimeout(resolve,1500));
 if(sql(s.DB_URL,"show track_functions;",{readonly:true}).trim()!=='pl') throw new Error('LOCAL_PERF_TRACK_FUNCTIONS_REQUIRED');
 for(const f of loadSeed(s).fixtures) {
  const actor=await resumeActor(s,f.owner);
  for(let run=0;run<6;run++) {
   const record=r=>rows.push({engine:'real PostgreSQL function statistics (separate profiling pass)',label,size:f.size,run,warm:run>0,...r});
   const copy=await candidateFixture(s,f.size);
   try {
    await previewFor(s,actor,f.trip,record,true);
    const p=await previewFor(s,copy.owner,copy.trip,record,true);
    await p.service.apply(p.who,p.preview,p.preview.confirmableRefs.slice(0,3),p.preview.hash);
   } finally {saveRows(label,rows);clearPreviews(s,f.trip,actor);await copy.cleanup();}
  }
 }
 console.log('PASS LOCAL_PERF_PROFILE reads='+rows.filter(r=>r.step.startsWith('read_inside_')).length);
}
export async function main(args=process.argv.slice(2)) {
 const o=perfArgs(args,['seed','original','optimized','restored','reapplied','sequence','verify','profile-original','profile-optimized','profile-restored','profile-reapplied']);
 if(o.command==='seed') return seedPerf();
 if(o.command.startsWith('profile-')) return profileBench(o.command);
 if(o.command==='verify') return verifyReads('verify');
 if(o.command==='sequence') {
  for(const [label,change] of [['original',null],['optimized','apply'],['restored','rollback'],['reapplied','apply']]) {
   if(change) perfSql({...o,command:change});
   await verifyReads(label);await bench(label);
   if(process.exitCode) throw new Error('LOCAL_PERF_SEQUENCE_STOPPED');
  }
  return;
 }
 await verifyReads(o.command);await bench(o.command);
}
entry({url:import.meta.url,run:()=>main()});
