import test from 'node:test';
import assert from 'node:assert/strict';
import { options,instance,configFor,parseStatus } from './common.mjs';
import { uiuxProductionPlan } from './uiux-seed.mjs';
import { uiuxArgs,scopedNames } from './uiux-env.mjs';
import { localEnvInvalid } from '../../lib/env/local.mjs';
import { validateDeployEnv } from '../../lib/env/deploy.mjs';
test('u identity and ports are fixed without changing b/c/p defaults',()=>{
 assert.deepEqual(options(['--layer','u']),{layer:'u',port:3300});
 assert.equal(instance('u').base,55720);assert.equal(instance('u').id,'trip-record-local-u');
 assert.equal(options([]).port,3000);assert.equal(options(['--layer','p']).port,3200);
 for(const port of [3000,3200,3301])assert.throws(()=>options(['--layer','u','--port',String(port)]));
 assert.throws(()=>configFor('u',3000));assert.match(configFor('u'),/port = 55722/);
 assert.throws(()=>parseStatus('API_URL="http://127.0.0.1:55521"\nDB_URL="postgresql://postgres:postgres@127.0.0.1:55522/postgres"','u'));
});
test('experience command parser refuses wrong layers, commands, ports and invalid dates',()=>{
 assert.deepEqual(uiuxArgs(['app']),{command:'app',today:'2035-01-10'});
 assert.equal(uiuxArgs(['app','--today','2035-01-18']).today,'2035-01-18');
 for(const args of [['up','--layer','c'],['app','--port','3000'],['reset','--today','2035-01-10'],['app','--today','2035-02-30'],['prune']])assert.throws(()=>uiuxArgs(args));
});
test('container and volume cleanup accepts exact u only',()=>{
 assert.deepEqual(scopedNames(['supabase_db_trip-record-local-u']),['supabase_db_trip-record-local-u']);
 for(const name of ['supabase_db_trip-record-local-c','supabase_db_trip-record-local-p','unrelated_trip-record-local-u','supabase_db_trip-record-local-u-copy'])assert.throws(()=>scopedNames([name]));
});
test('deployment verification refuses every UIUX override name',()=>{
 for(const name of ['LOCAL_UIUX_TODAY','NEXT_PUBLIC_LOCAL_UIUX_TODAY','NEXT_PUBLIC_LOCAL_UIUX_LAYER'])assert.ok(validateDeployEnv({[name]:'u'}).invalid.includes(name));
});

test('u overrides fail closed for other APIs, hosted contexts and malformed dates',()=>{
 const env={NEXT_PUBLIC_LOCAL_AUTH:'1',NODE_ENV:'development',NEXT_PUBLIC_LOCAL_UIUX_LAYER:'u',NEXT_PUBLIC_LOCAL_UIUX_TODAY:'2035-01-10',NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:55721'};
 assert.deepEqual(localEnvInvalid(env),[]);
 for(const patch of [{NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:55521'},{NODE_ENV:'production'},{APP_ENV:'production'},{VERCEL_ENV:'preview'},{NEXT_PUBLIC_LOCAL_UIUX_LAYER:'c'},{NEXT_PUBLIC_LOCAL_UIUX_TODAY:'2035-02-30'}])assert.ok(localEnvInvalid({...env,...patch}).length);
});

test('u production plan verifies sealed 01..09 in order, and app restart is explicit',()=>{
 assert.equal(uiuxArgs(['restart']).command,'restart');
 const plan=uiuxProductionPlan();
 assert.equal(plan.length,9);assert.ok(plan[7].path.endsWith('/08_shared_bookings.sql'));assert.ok(plan[8].path.endsWith('/09_mates_tidy_fix.sql'));
});
