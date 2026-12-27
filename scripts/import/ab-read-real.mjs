/** Coordinator-only disposable p. Never reads credentials files directly or accepts a URL. */
import assert from 'node:assert/strict';
import pg from 'pg';
import { performance } from 'node:perf_hooks';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { perfArgs, perfTarget, functionSnapshot, assertPrivileges } from '../local/perf-sql.mjs';
import { instance, sql } from '../local/common.mjs';
import { loadSeed, dataSnapshot } from './real-fixture.mjs';
import { manifest, switchSQL, candidateStatements, planCounts, rlsSnapshotSQL } from './ab-read-sql.mjs';
import { seedOracle, rawVersion, proveRealReviewed } from './oracle-read.mjs';
import { csvHeader, csv } from './ab-read-run.mjs';
import { timingSettingsSQL, timingSettingsSafe } from './ab-read-timing.mjs';

const o=perfArgs(process.argv.slice(2),['apply','rollback','verify','timing','plans']);
const s=perfTarget(),directory=join(instance('p').directory,'phase4b');
mkdirSync(directory,{recursive:true,mode:0o700});
const baselineFile=join(directory,'reviewed.json');
const current=functionSnapshot(s);
const policies=sql(s.DB_URL,rlsSnapshotSQL,{readonly:true});
const digest=()=>sql(s.DB_URL,"select md5(prosrc) from pg_proc where oid='app_import_read(uuid)'::regprocedure;",{readonly:true}).trim();
if(o.command==='apply') {
 proveRealReviewed(s);
 assert.equal(digest(),manifest.reviewed_md5);
 // A previous baseline must agree; never overwrite evidence.
 try {assert.deepEqual(JSON.parse(readFileSync(baselineFile)),current);}catch(error){if(error.code!=='ENOENT')throw error;writeFileSync(baselineFile,JSON.stringify(current),{mode:0o600,flag:'wx'});}
 sql(s.DB_URL,switchSQL('apply',current));assertPrivileges(current,functionSnapshot(s));
 console.log('PASS PHASE4B_APPLY');
} else {
 const baseline=JSON.parse(readFileSync(baselineFile));
 if(o.command==='rollback') {sql(s.DB_URL,switchSQL('rollback',baseline));assert.deepEqual(functionSnapshot(s),baseline);proveRealReviewed(s);console.log('PASS PHASE4B_EXACT_ROLLBACK');}
 else if(o.command==='verify') {assert.equal(digest(),manifest.reviewed_md5);assert.deepEqual(current,baseline);proveRealReviewed(s);console.log('PASS PHASE4B_REVIEWED_EXACT');}
 else {
  // Start from explicit B, measure interleaved A/B/A/B, always restore reviewed on exit.
  assert.equal(digest(),manifest.candidate_md5);assertPrivileges(baseline,current);
  const seed=loadSeed(s),client=new pg.Client({connectionString:s.DB_URL});
  await client.connect();
  console.log(csvHeader);
  try {
   for(const size of [5,50,200]) {
    const f=seed.fixtures.find(f=>f.size===size);
    assert.deepEqual(dataSnapshot(s,f.trip),f.baseline);
    const expected=seedOracle({rows:f.baseline.candidates,version:rawVersion(s,f.trip)});
    for(let iteration=0;iteration<4;iteration++) {
     const variant=iteration%2?'B':'A';
     await client.query(switchSQL(variant==='A'?'rollback':'apply',baseline));
     for(const [actor,a] of [[1,f.owner],[2,f.member]]) {
      await client.query('begin; set local role authenticated; set local statement_timeout=\'8s\'');
      await client.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:a.user,role:'authenticated'})]);
      const read=()=>client.query('select public.app_import_read($1) r',[f.trip]).then(r=>r.rows[0].r);
      assert.deepEqual(await read(),expected);
      if(o.command==='timing') {
       // Fail if tracing was accidentally left on in this backend/server.
       assert.equal((await client.query('show track_functions')).rows[0].track_functions,'none');
       const tracing=await client.query(timingSettingsSQL);
       assert.ok(timingSettingsSafe(tracing.rows),'TIMING_TRACING_OR_TIMEOUT_UNSAFE');
       const start=performance.now(),actual=await read(),ms=performance.now()-start;
       assert.deepEqual(actual,expected);console.log(csv({engine:'PG17',size,actor,phase:'timing',variant,iteration,ms:ms.toFixed(3)}));
      } else {
       await client.query('set local role app_import_adapter');
       const totals={candidate_scans:0,candidate_rows:0,shared_hit_blocks:0,shared_read_blocks:0};
       for(const statement of candidateStatements(variant==='A'?'rollback':'apply',f.trip)) {
        const p=(await client.query('explain(analyze,buffers,format json) '+statement)).rows[0]['QUERY PLAN'][0].Plan;
        const counts=planCounts(p);for(const key of Object.keys(totals))totals[key]+=counts[key]??0;
       }
       assert.equal(totals.candidate_scans,variant==='A'?2:1);
       console.log(csv({engine:'PG17',size,actor,phase:'candidate_plan',variant,iteration,...totals}));
      }
      await client.query('commit');
     }
     assertPrivileges(baseline,functionSnapshot(s));
    }
   }
  } finally {
   await client.query('rollback').catch(()=>{});await client.end();
   // Even a timeout leaves the exact reviewed implementation, without deleting evidence.
   if(digest()===manifest.candidate_md5)sql(s.DB_URL,switchSQL('rollback',baseline));
   assert.deepEqual(functionSnapshot(s),baseline);proveRealReviewed(s);
  }
 }
}

assert.equal(sql(s.DB_URL,rlsSnapshotSQL,{readonly:true}),policies);
