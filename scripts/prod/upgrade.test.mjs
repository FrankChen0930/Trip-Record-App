import test from 'node:test';
import assert from 'node:assert/strict';
import { argumentsFor,loadSteps,applySteps,transactionSql } from './upgrade.mjs';
import { readFile } from 'node:fs/promises';
import { pgEnvironment } from './backup.mjs';
const url='postgresql://synthetic:synthetic@127.0.0.1:55661/postgres';
test('production runner requires target, exact confirmation and explicit owner for writes',()=>{
  for(const args of [[],['plan'],['inventory','--target-url',url],['apply','--target-url',url,'--confirm','TRAVEL RECORD APPLY']]) assert.throws(()=>argumentsFor(args));
  assert.equal(argumentsFor(['plan','--target-url',url,'--confirm','TRAVEL RECORD PLAN','--app-only']).mode,'plan');
  assert.throws(()=>argumentsFor(['plan','--target-url',url,'--confirm','TRAVEL RECORD PLAN','--unknown']));
});
test('production app manifest is sealed, ordered and excludes fixture/performance/test-only SQL',async()=>{
  const steps=await loadSteps({appOnly:true});
  assert.equal(steps[0].source,'supabase/hotfix/realtime_drop_trip_itinerary_only.sql');
  assert.equal(steps.at(-1).id,'33_media_switch');
  for(const s of steps) {
    assert.doesNotMatch(s.path,/staging|fixtures|phase4a1|phase4b|baseline_inferred/);
    assert.doesNotMatch(s.sql,/^\s*(begin|commit);\s*$/im,'runner owns transaction boundaries');
  }
});
test('backup client receives only explicit target; refuses libpq options and never inherits PG endpoints',()=>{
  const env=pgEnvironment(url);
  assert.equal(env.PGHOST,'127.0.0.1');assert.equal(env.PGPORT,'55661');
  assert.throws(()=>pgEnvironment(url+'?options=unsafe'));
  assert.throws(()=>pgEnvironment('https://example.test'));
});
test('failed step rolls back without advancing progress or executing the next step',async()=>{
  const expected=JSON.parse(await readFile(new URL('../../supabase/production/expected-columns.json',import.meta.url),'utf8'));
  const queries=[];
  const db={query:async(sql)=>{
    queries.push(sql);
    if(sql.includes('pg_try_advisory_lock'))return {rows:[{ok:true}]};
    if(sql.includes('duplicate_tickets'))return {rows:[{tables:13,duplicate_tickets:0,invalid_amounts:0,orphan_trips:0,private_buckets:2,storage_rls:true}]};
    if(sql.includes("to_regclass('app_upgrade.progress')"))return {rows:[{started:false}]};
    if(sql.includes('information_schema.columns'))return {rows:expected};
    if(sql.includes('count(*)::int n'))return {rows:[{n:1}]};
    if(sql==='FAIL')throw new Error('sensitive SQL data');
    return {rows:[]};
  }};
  await assert.rejects(applySteps(db,[{id:'one',sha256:'abc',sql:'FAIL'},{id:'two',sha256:'def',sql:'NEVER'}],'00000000-0000-4000-8000-000000000001',()=>{}),/STEP_FAILED:one/);
  assert.ok(queries.includes('rollback'));assert.ok(!queries.includes('NEVER'));
  assert.ok(!queries.some(q=>q.startsWith('insert into app_upgrade.progress')));
});
test('AI migration outer transaction is normalized; internal commits cannot escape the progress transaction',()=>{
  assert.equal(transactionSql('-- source\nbegin;\nselect 1;\ncommit;').trim(),'-- source\n\nselect 1;');
  assert.throws(()=>transactionSql('select 1; commit; select 2;'),/STEP_TRANSACTION_CONTROL/);
  assert.throws(()=>transactionSql('begin; select 1;'),/STEP_TRANSACTION_CONTROL/);
  assert.doesNotThrow(()=>transactionSql("do $$ begin perform 1; end $$;"));
});
