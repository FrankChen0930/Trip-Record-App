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
  assert.match((await c.rpc('app_import_prepare',{})).error.message,/statement timeout/);
  assert.equal(rows[0].step,'app_import_prepare');assert.equal(rows[0].outcome,'timeout');assert.equal(rows[0].real_pg_ms,null);assert.equal(rows[0].internal_read_upper_bound,1);
 } finally {globalThis.fetch=saved;}
});

test('separate profiler records exactly one internal read; missing/concurrent stats fail without a duration',async()=>{
 for(const count of [0,1,2]) {
  const rows=[];let calls=0;
  const client=profiledClient({}, {rpc:async()=>({data:null,error:null})},r=>rows.push(r),{readStats:()=>calls++===0?{calls:10,ms:50}:{calls:10+count,ms:53},pause:async()=>{}});
  if(count===1) await client.rpc('app_import_prepare',{});else await assert.rejects(client.rpc('app_import_prepare',{}),/FUNCTION_STATS_MISSING_OR_CONCURRENT/);
  assert.equal(rows[0].real_pg_ms,count===1?3:null);assert.equal(rows[0].outcome,count===1?'success':'failure');
 }
});

test('raw CSV quotes PostgreSQL messages and leaves failed timings empty',()=>{
 assert.equal(csvCell('column "synthetic", missing'),'"column ""synthetic"", missing"');
 assert.equal(csvCell(null),'""');assert.equal(csvCell(1.25),'"1.25"');
});
