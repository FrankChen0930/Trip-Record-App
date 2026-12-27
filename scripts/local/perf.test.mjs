import test from 'node:test';
import assert from 'node:assert/strict';
import { options, instance, configFor, layerPlan } from './common.mjs';
import { assertPerfTarget, perfArgs, perfManifest, assertPrivileges, perfSql, profilingCommand } from './perf-sql.mjs';
import { teardownPlan, perfLayer } from './perf-layer.mjs';
const good=()=>({layer:'p',config:configFor('p'),db:'postgresql://postgres:synthetic@127.0.0.1:55622/postgres',containers:[{Name:'/supabase_db_trip-record-local-p',State:{Running:true},NetworkSettings:{Ports:{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'55622'}]}}}]});
test('perf arguments and ports fail closed without an explicit p',async()=>{
 for(const layer of ['b','c']) {assert.throws(()=>perfSql({layer,command:'apply'}),/LAYER_P_ONLY/);await assert.rejects(perfLayer({layer,port:3200,command:'teardown'}),/LAYER_P_ONLY/);}
 assert.deepEqual(perfArgs(['--layer','p','apply']),{layer:'p',port:3200,command:'apply'});
 for(const args of [['apply'],['--layer','c','apply'],['--layer','b','rollback'],['--layer','p','--port','3000','apply'],['--layer','p','--layer','p','apply'],['--layer','p','reset']]) assert.throws(()=>perfArgs(args));
 assert.equal(options(['--layer','p']).port,3200);assert.equal(instance('p').api,'http://127.0.0.1:55621');
 assert.throws(()=>configFor('p',3000));assert.match(configFor('p'),/major_version = 17/);
});
test('perf identity verifies project, database and live exact container binding',()=>{
 assert.doesNotThrow(()=>assertPerfTarget(good()));
 for(const layer of ['b','c']) assert.throws(()=>assertPerfTarget({...good(),layer}));
 for(const db of ['postgresql://postgres:x@127.0.0.1:55522/postgres','postgresql://postgres:x@remote.test:55622/postgres','postgresql://postgres:x@127.0.0.1:55622/other']) assert.throws(()=>assertPerfTarget({...good(),db}));
 assert.throws(()=>assertPerfTarget({...good(),config:configFor('c')}));
 for(const mutate of [c=>c.Name='/supabase_db_trip-record-local-c',c=>c.State.Running=false,c=>c.NetworkSettings.Ports['5432/tcp'][0].HostIp='0.0.0.0',c=>c.NetworkSettings.Ports['5432/tcp'][0].HostPort='55522']) {const value=good();mutate(value.containers[0]);assert.throws(()=>assertPerfTarget(value));}
 assert.throws(()=>assertPerfTarget({...good(),containers:[]}));
});
test('perf manifest is separate from every daily plan, includes checked rollback',async()=>{
 const m=perfManifest();assert.ok(m.rollback.path.endsWith('.rollback.sql'));
 for(const layer of ['b','c','p']) assert.ok(!(await layerPlan(layer)).some(f=>f.path.includes('phase4a1')));
 assert.deepEqual(await layerPlan('p'),await layerPlan('c'));
});
test('teardown accepts only exact project resources and never a b/c or global target',()=>{
 assert.deepEqual(teardownPlan(['supabase_db_trip-record-local-p'],['supabase_storage_trip-record-local-p']),{containers:['supabase_db_trip-record-local-p'],volumes:['supabase_storage_trip-record-local-p']});
 for(const name of ['supabase_db_trip-record-local-c','supabase_db_trip-record-local-b','trip-record-local-p','--all','x_trip-record-local-p']) {assert.throws(()=>teardownPlan([name],[]));assert.throws(()=>teardownPlan([],[name]));}
});
test('snapshot comparison detects owner, grants, config, security and helper drift',()=>{
 const rows=[{signature:'app_import_read(uuid)',definition:'old',proacl:'a',proowner:'1',proconfig:['search_path=""'],prosecdef:true},{signature:'app_import.allowed(uuid)',definition:'helper'}];
 assert.doesNotThrow(()=>assertPrivileges(rows,[{...rows[0],definition:'new'},rows[1]]));
 for(const key of ['proacl','proowner','proconfig','prosecdef']) assert.throws(()=>assertPrivileges(rows,[{...rows[0],[key]:null},rows[1]]));
 assert.throws(()=>assertPrivileges(rows,[rows[0],{...rows[1],definition:'changed'}]));
});

test('profiling uses only the exact p Unix socket administrator and changes no user privileges',()=>{
 for(const command of ['profile-on','profile-off']) {
  const p=profilingCommand(command);
  assert.deepEqual(p.args,['exec','-i','--user','postgres','supabase_db_trip-record-local-p','psql','-X','--no-password','-qAt','-v','ON_ERROR_STOP=1','-h','/var/run/postgresql','-p','5432','-U','supabase_admin','-d','postgres','-f','-']);
  assert.match(p.input,/current_user<>'supabase_admin'/);assert.match(p.input,/rolsuper/);
  assert.doesNotMatch(p.input,/grant|statement_timeout|security definer|row_security/i);
 }
 assert.throws(()=>profilingCommand('apply'));
});
