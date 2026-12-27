import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { reply, sizes } from './real-fixture.mjs';
import { summary, timedClient, profiledClient, csvCell } from './bench-real.mjs';
import { adaptCandidateReply } from '../../lib/import/ai-candidates.ts';
test('fixed A08 first reply stays byte-identical and has at least three importable candidates',()=>{
 assert.equal(createHash('sha256').update(reply()).digest('hex'),'5a94b4c82632ba60f00a2957cf0ba5d2e804d2c7888a1e6909168722881d5185');
 assert.deepEqual(sizes,[5,15,50,200]);
 const req=adaptCandidateReply(reply(),'00000000-0000-4000-8000-000000000080',{requestId:'synthetic',pastedOn:'2026-12-27'});
 assert.equal(req.items.length,11);assert.equal(req.items.flatMap(i=>i.sources).length,12);
 assert.equal(req.items.filter(i=>i.payload.estimated_cost).length,1);
 assert.equal(req.items.find(i=>i.payload.name_zh==='漢江公園').payload.estimated_cost.amount_minor,'0');
 assert.equal(req.items.find(i=>i.payload.name_zh==='景福宮').payload.estimated_cost,undefined);
});
test('timeouts and failures never enter successful median/max, including all failures',()=>{
 const rows=[{outcome:'success',real_pg_ms:1},{outcome:'timeout',real_pg_ms:null},{outcome:'success',real_pg_ms:3},{outcome:'failure',real_pg_ms:null}];
 assert.deepEqual(summary(rows),{success:2,timeout:1,failed:1,median_ms:2,max_ms:3});
 assert.deepEqual(summary([{outcome:'success',real_pg_ms:null}]),{success:1,timeout:0,failed:0,median_ms:null,max_ms:null});
 assert.deepEqual(summary(rows.filter(r=>r.outcome!=='success')),{success:0,timeout:1,failed:1,median_ms:null,max_ms:null});
});
test('RPC transport logs one explicit read with the GoTrue JWT and never service credentials',async()=>{
 const saved=globalThis.fetch,rows=[];
 globalThis.fetch=async(url,opts)=>{
  assert.equal(url,'http://127.0.0.1:55621/rest/v1/rpc/app_import_read');
  assert.equal(opts.headers.apikey,'synthetic-anon');assert.equal(opts.headers.Authorization,'Bearer synthetic-password-jwt');
  assert.equal(opts.redirect,'error');return Response.json({places:[],records:[],version:'synthetic'});
 };
 try {
  const c=timedClient({API_URL:'http://127.0.0.1:55621',ANON_KEY:'synthetic-anon',SERVICE_ROLE_KEY:'must-never-be-used'},{session:{access_token:'synthetic-password-jwt'}},r=>rows.push(r));
  assert.equal((await c.rpc('app_import_read',{p_trip:'synthetic'})).error,null);
  assert.equal(rows.length,1);assert.equal(rows[0].explicit_read_count,1);assert.equal(rows[0].outcome,'success');assert.equal(rows[0].pglite_ms,null);
 } finally {globalThis.fetch=saved;}
});
test('statement timeout keeps the failing RPC step and no duration',async()=>{
 const saved=globalThis.fetch,rows=[];globalThis.fetch=async()=>Response.json({code:'57014',message:'canceling statement due to statement timeout'},{status:500});
 try {
  const c=timedClient({API_URL:'http://127.0.0.1:55621',ANON_KEY:'synthetic-anon'},{session:{access_token:'synthetic-jwt'}},r=>rows.push(r));
  await assert.rejects(c.rpc('app_import_prepare',{}),{code:'57014',message:'canceling statement due to statement timeout'});
  assert.equal(rows[0].step,'app_import_prepare');assert.equal(rows[0].outcome,'timeout');assert.equal(rows[0].real_pg_ms,null);assert.equal(rows[0].internal_read_upper_bound,1);
 } finally {globalThis.fetch=saved;}
});

test('separate profiler records exactly one internal read; missing/concurrent stats fail without a duration',async()=>{
 for(const name of ['app_import_read','app_import_prepare','app_import_apply']) for(const count of [0,1,2,-1]) {
  const rows=[];let calls=0;
  const client=profiledClient({}, {rpc:async()=>({data:null,error:null})},r=>rows.push(r),{readStats:()=>calls++===0?{calls:10,ms:50}:{calls:10+count,ms:53},pause:async()=>{}});
  if(count===1) await client.rpc(name,{});else await assert.rejects(client.rpc(name,{}),/FUNCTION_STATS_MISSING_OR_CONCURRENT/);
  assert.equal(rows[0].real_pg_ms,count===1?3:null);assert.equal(rows[0].outcome,count===1?'success':'failure');
  assert.equal(rows[0].observed_read_count,count);
 }
});

test('profiler waits up to 25s for pooled backend flush, including the last poll',async()=>{
 for(const flushAt of [101,250,251]) {
  let waited=0;
  const rows=[];
  const client=profiledClient({}, {rpc:async()=>({data:null,error:null})},r=>rows.push(r),{
   readStats:()=>({calls:waited>=flushAt*100?11:10,ms:waited>=flushAt*100?53:50}),
   pause:async ms=>{assert.equal(ms,100);waited+=ms;},
  });
  if(flushAt<=250)await client.rpc('app_import_read',{});
  else await assert.rejects(client.rpc('app_import_read',{}),/FUNCTION_STATS_MISSING_OR_CONCURRENT/);
  assert.equal(waited,Math.min(flushAt,250)*100);
  assert.equal(rows[0].observed_read_count,flushAt<=250?1:0);
  assert.equal(rows[0].real_pg_ms,flushAt<=250?3:null);
 }
});

test('raw CSV quotes PostgreSQL messages and leaves failed timings empty',()=>{
 assert.equal(csvCell('column "synthetic", missing'),'"column ""synthetic"", missing"');
 assert.equal(csvCell(null),'""');assert.equal(csvCell(1.25),'"1.25"');
});

// Inject only synthetic transports/fixtures: no Docker, Auth or SQL is contacted.
import { mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { bench, verifyReads, compareRead, profileBench, saveRows } from './bench-real.mjs';
import { failureFields, sanitizedMessage, strictPerfLabel } from '../local/perf-results.mjs';
const timeout=()=>Object.assign(new Error('canceling statement due to statement timeout'),{code:'57014'});
function syntheticDeps(directory) {
 const fixtures=sizes.map(size=>({size,trip:`seed-${size}`,baseline:{size},owner:{role:'organizer'},member:{role:'member'}}));
 return {directory,perfTarget:()=>({}),loadSeed:()=>({fixtures}),dataSnapshot:(_s,trip)=>({size:Number(trip.split('-')[1])}),
  resumeActor:async(_s,a)=>a,functionSnapshot:()=>[{signature:'synthetic'}]};
}
test('all eight actor reads survive original timeouts, persist no failed duration/JSON, then compare four labels',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'p4a1-read-')),exit=process.exitCode;
 const deps=syntheticDeps(directory);let label='original';
 deps.timedClient=(_s,actor)=>({rpc:async(_name,{p_trip})=>{
  if(['original','restored'].includes(label)&&p_trip==='seed-15'&&actor.role==='organizer')throw timeout();
  return {data:{trip:p_trip,actor:actor.role,places:[]},error:null};
 }});
 try {
  const original=await verifyReads(label,deps);
  assert.equal(original.length,8);assert.equal(process.exitCode,1);
  const failed=original.find(r=>r.outcome==='timeout');
  assert.equal(failed.size,15);assert.equal(failed.actor,'organizer');assert.equal(failed.real_pg_ms,null);assert.equal(failed.error_code,'57014');assert.ok(!('result' in failed));
  assert.deepEqual(JSON.parse(readFileSync(join(directory,'read-original.json'),'utf8')),original);
  assert.match(readFileSync(join(directory,'read-original.csv'),'utf8'),/"15","organizer","timeout","","57014"/);
  await assert.rejects(verifyReads('original',deps),/LOCAL_PERF_ORIGINAL_BASELINE_EXISTS/);
  for(label of ['optimized','restored','reapplied']) {
   process.exitCode=undefined;
   const rows=await verifyReads(label,deps);
   assert.equal(rows.length,8);assert.equal(rows.filter(r=>r.comparison==='failure').length,0);
   const row=rows.find(r=>r.size===15&&r.actor==='organizer');
   assert.equal(row.comparison,label==='optimized'?'optimized_first_success':label==='restored'?'restored_timeout':'equal_optimized_baseline');
   assert.equal(process.exitCode,label==='restored'?1:undefined);
  }
  assert.equal(JSON.parse(readFileSync(join(directory,'read-optimized-baseline.json'),'utf8')).length,1);
 } finally {process.exitCode=exit;rmSync(directory,{recursive:true,force:true});}
});
test('equality rejects changed JSON, missing actor/seed, baseline failures and optimized/reapplied timeouts',()=>{
 const row={trip:'synthetic',size:5,actor:'member',outcome:'success',result:{private:'synthetic'}};
 const base=[{...row,result:{private:'other synthetic'}}];
 assert.throws(()=>compareRead(row,base,[],'optimized'),/READ_MISMATCH/);
 assert.throws(()=>compareRead(row,[{...row,trip:'other'}],[],'optimized'),/BASELINE_MISSING/);
 assert.throws(()=>compareRead(row,[{...row,outcome:'failure'}],[],'optimized'),/ORIGINAL_READ_FAILED/);
 const timed=[{...row,outcome:'timeout',result:undefined}],optimized=[];
 assert.equal(compareRead(row,timed,optimized,'optimized'),'optimized_first_success');
 assert.equal(compareRead(row,timed,optimized,'restored'),'equal_optimized_baseline');
 assert.throws(()=>compareRead({...row,result:{}},timed,optimized,'reapplied'),/OPTIMIZED_MISMATCH/);
 for(const label of ['optimized','reapplied']) assert.throws(()=>compareRead(timed[0],timed,optimized,label),/EXPECTED_SUCCESS/);
 assert.throws(()=>compareRead(row,timed,[],'reapplied'),/OPTIMIZED_BASELINE_MISSING/);
});
function measurementDeps(directory) {
 const deps=syntheticDeps(directory),cleaned=[],cleared=[];
 deps.dataSnapshot=(_s,trip)=>trip.startsWith('seed-')?{size:Number(trip.split('-')[1])}:{candidates:Array(Number(trip.split('-')[1])+3).fill({})};
 deps.candidateFixture=async(_s,size)=>({size,trip:`copy-${size}`,owner:{},cleanup:async()=>cleaned.push(size)});
 deps.clearPreviews=(_s,trip)=>cleared.push(trip);
 deps.saveRows=(label,rows)=>saveRows(label,rows,directory);
 const rpc=async(record,size,step)=>{
  if((size===5&&step==='app_import_read')||(size===15&&step==='app_import_prepare')||(size===50&&step==='app_import_apply')) {
   record({step,...failureFields(timeout())});throw timeout();
  }
  record({step,outcome:'success',real_pg_ms:2});return {data:{},error:null};
 };
 deps.timedClient=(_s,_a,record)=>({rpc:async(name,{p_trip})=>rpc(record,Number(p_trip.split('-')[1]),name)});
 deps.previewFor=async(_s,_a,trip,record)=>{
  const size=Number(trip.split('-')[1]);await rpc(record,size,'app_import_read');await rpc(record,size,'app_import_prepare');
  return {who:{},preview:{confirmableRefs:['a','b','c'],hash:'synthetic'},service:{apply:async()=>{
   await rpc(record,size,'app_import_apply');return {createdIds:['a','b','c']};
  }}};
 };
 deps.pause=async()=>{};deps.sql=()=> 'pl';
 return {deps,cleaned,cleared};
}
test('bench runs every size, first plus five warm, through read/prepare/apply timeouts and writes summaries',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'p4a1-bench-')),exit=process.exitCode;
 try {
  const {deps,cleaned,cleared}=measurementDeps(directory),rows=await bench('original',deps);
  assert.equal(cleaned.length,24);assert.equal(cleared.length,24);assert.equal(process.exitCode,1);
  for(const size of sizes) assert.deepEqual([...new Set(rows.filter(r=>r.size===size).map(r=>r.run))],[0,1,2,3,4,5]);
  for(const [size,step] of [[5,'app_import_read'],[15,'app_import_prepare'],[50,'app_import_apply']]) {
   const failures=rows.filter(r=>r.size===size&&r.step===step);
   assert.ok(failures.length>=6);assert.ok(failures.every(r=>r.outcome==='timeout'&&r.real_pg_ms===null&&r.error_code==='57014'));
  }
  assert.equal(rows.filter(r=>r.size===200&&r.step==='confirm_service'&&r.outcome==='success').length,6);
  const saved=JSON.parse(readFileSync(join(directory,'original.summary.json'),'utf8'));
  assert.equal(saved.sizes.length,4);
  assert.equal(saved.summaries.find(r=>r.key==='200/app_import_apply/false').success,1);
  assert.equal(saved.summaries.find(r=>r.key==='200/app_import_apply/true').success,5);
  assert.equal(saved.summaries.find(r=>r.key==='50/app_import_apply/true').median_ms,null);
 } finally {process.exitCode=exit;rmSync(directory,{recursive:true,force:true});}
});
test('profile pass continues every run/size independently after read, prepare and apply timeouts',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'p4a1-profile-')),exit=process.exitCode;
 try {
  const {deps,cleaned,cleared}=measurementDeps(directory),rows=await profileBench('profile-original',deps);
  assert.equal(cleaned.length,24);assert.equal(cleared.length,24);
  for(const size of sizes) assert.deepEqual([...new Set(rows.filter(r=>r.size===size).map(r=>r.run))],[0,1,2,3,4,5]);
  assert.ok(rows.some(r=>r.size===50&&r.step==='app_import_apply'&&r.outcome==='timeout'));
  assert.equal(rows.filter(r=>r.size===200&&r.step==='app_import_apply'&&r.outcome==='success').length,6);
  assert.ok(rows.filter(r=>r.outcome==='timeout').every(r=>r.real_pg_ms===null));
  assert.ok(rows.filter(r=>['profile_preview','profile_confirm'].includes(r.step)).every(r=>r.real_pg_ms===null));
  assert.ok(existsSync(join(directory,'profile-original.summary.json')));assert.equal(process.exitCode,1);
 } finally {process.exitCode=exit;rmSync(directory,{recursive:true,force:true});}
});
test('profiler timeout has no internal duration and never polls stats as if successful',async()=>{
 const rows=[];let calls=0;
 const client=profiledClient({}, {rpc:async()=>{throw timeout();}},r=>rows.push(r),{readStats:()=>{calls++;return {calls:0,ms:0};},pause:async()=>assert.fail('must not poll timeout')});
 await assert.rejects(client.rpc('app_import_apply',{}),{code:'57014'});
 assert.equal(calls,1);assert.equal(rows[0].outcome,'timeout');assert.equal(rows[0].real_pg_ms,null);
});
test('entry retains fixed LOCAL code and only emits short sanitized diagnostics with LOCAL_DEBUG=1',()=>{
 const directory=mkdtempSync(join(tmpdir(),'p4a1-debug-'));
 try {
  const file=join(directory,'entry.mjs');
  writeFileSync(file,`import {perfEntry} from ${JSON.stringify(new URL('../local/perf-results.mjs',import.meta.url).href)};\nperfEntry({url:import.meta.url,run:()=>{throw new TypeError('synthetic eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzeW50aGV0aWMifQ.signature password=synthetic-secret\\nmessage');}});`);
  for(const debug of ['0','1']) {
   const result=spawnSync(process.execPath,[file],{encoding:'utf8',env:{PATH:process.env.PATH,LOCAL_DEBUG:debug}});
   assert.ifError(result.error);assert.equal(result.status,1);assert.match(result.stderr,/LOCAL_FAILED/);assert.doesNotMatch(result.stderr,/eyJ|synthetic-secret/);
   if(debug==='1')assert.match(result.stderr,/LOCAL_DEBUG TypeError synthetic \[JWT\]/);else assert.equal(result.stderr.trim(),'LOCAL_FAILED');
  }
  for(const script of ['bench-real.mjs','correct-real.mjs']) {
   const result=spawnSync(process.execPath,['--experimental-strip-types',new URL(script,import.meta.url).pathname,'--layer','c',script==='bench-real.mjs'?'original':'run'],{encoding:'utf8',env:{PATH:process.env.PATH,LOCAL_DEBUG:'1'}});
   assert.equal(result.status,1);assert.match(result.stderr,/LOCAL_DEBUG Error LOCAL_PERF_LAYER_P_ONLY/);assert.match(result.stderr,/\nLOCAL_PERF_LAYER_P_ONLY\n/);
  }
  assert.ok(sanitizedMessage('a'.repeat(500)).length<=300);
  assert.equal(strictPerfLabel('original'),false);assert.equal(strictPerfLabel('restored'),false);
  assert.equal(strictPerfLabel('optimized'),true);assert.equal(strictPerfLabel('reapplied'),true);
 } finally {rmSync(directory,{recursive:true,force:true});}
});

test('bench and profile reject mutated previews, short receipts and wrong candidate counts exactly once per sample',async()=>{
 const exit=process.exitCode;
 for(const runner of [bench,profileBench]) for(const defect of ['preview','receipt','candidates','none']) {
  const rows=[],cleaned=[],cleared=[];
  let mutated=false;
  const baseline={candidates:Array(5).fill({})};
  const deps={
   perfTarget:()=>({}),loadSeed:()=>({fixtures:[{size:5,trip:'seed',owner:{},baseline}]}),resumeActor:async()=>({}),
   dataSnapshot:(_s,trip)=>trip==='seed'?(mutated?{candidates:[]}:baseline):{candidates:Array(defect==='candidates'?7:8).fill({})},
   timedClient:()=>({rpc:async()=>({data:{},error:null})}),
   candidateFixture:async()=>({trip:'copy',owner:{},cleanup:async()=>cleaned.push(true)}),
   clearPreviews:()=>{mutated=false;cleared.push(true);},
   previewFor:async(_s,_a,trip)=>{
    if(trip==='seed'&&defect==='preview')mutated=true;
    return {who:{},preview:{confirmableRefs:['a','b','c'],hash:'synthetic'},service:{apply:async()=>({createdIds:defect==='receipt'?['a','b']:['a','b','c']})}};
   },
   saveRows:(_label,samples)=>{rows.splice(0,rows.length,...samples);},pause:async()=>{},sql:()=> 'pl',
  };
  try {
   process.exitCode=undefined;
   await runner('original',deps);
   const previewStep=runner===bench?'preview_service_and_prepare':'profile_preview';
   const confirmStep=runner===bench?'confirm_service':'profile_confirm';
   for(const step of [previewStep,confirmStep]) {
    const group=rows.filter(r=>r.step===step),failed=defect==='preview'?step===previewStep:['receipt','candidates'].includes(defect)&&step===confirmStep;
    assert.equal(group.length,6);
    assert.deepEqual(group.map(r=>r.run),[0,1,2,3,4,5]);
    assert.ok(group.every(r=>failed?r.outcome==='failure'&&r.error_code==='ASSERTION'&&r.real_pg_ms===null:r.outcome==='success'&&(runner===profileBench?r.real_pg_ms===null:Number.isFinite(r.real_pg_ms))));
    if(failed)assert.deepEqual(summary(group),{success:0,timeout:0,failed:6,median_ms:null,max_ms:null});
   }
   assert.equal(cleaned.length,6);assert.equal(cleared.length,6);
   assert.equal(process.exitCode,defect==='none'?undefined:1);
  } finally {process.exitCode=exit;}
 }
});
