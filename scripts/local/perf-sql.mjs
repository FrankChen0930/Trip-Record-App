/** Explicit, separate opt-in path. Never imported by local:up or upgrade manifests. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { entry, instance, options, root, run, sql, status } from './common.mjs';
import { transactionBody } from './local-upgrade.mjs';

export function perfArgs(args = process.argv.slice(2), commands = ['apply','rollback','status','snapshot','profile-on','profile-off']) {
  const command = args.at(-1);
  if (!commands.includes(command)) throw new Error('LOCAL_PERF_COMMAND');
  const o = options(args.slice(0,-1));
  if (o.layer !== 'p') throw new Error('LOCAL_PERF_LAYER_P_ONLY');
  return { ...o, command };
}
export function assertPerfTarget({ layer, config, db, containers }) {
  if (layer !== 'p' || !config.includes('\nproject_id = "trip-record-local-p"\n') || !config.includes('\nport = 55622\n')) throw new Error('LOCAL_PERF_IDENTITY');
  const url = new URL(db);
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') throw new Error('LOCAL_PERF_DATABASE');
  if (!['127.0.0.1','localhost'].includes(url.hostname) || url.port !== '55622' || url.pathname !== '/postgres' || url.username !== 'postgres' || url.search || url.hash) throw new Error('LOCAL_PERF_DATABASE');
  const c = containers.length === 1 && containers[0];
  const bindings = c?.NetworkSettings?.Ports?.['5432/tcp'];
  if (c?.Name !== '/supabase_db_trip-record-local-p' || !c.State?.Running || !bindings?.length || bindings.some(b => b.HostIp !== '127.0.0.1' || b.HostPort !== '55622')) throw new Error('LOCAL_PERF_CONTAINER');
}
export function perfTarget() {
  const s = status('p');
  assertPerfTarget({ layer:'p', config:readFileSync(join(instance('p').directory,'supabase/config.toml'),'utf8'), db:s.DB_URL,
    containers:JSON.parse(run('docker',['inspect','supabase_db_trip-record-local-p'])) });
  if (sql(s.DB_URL,"select current_setting('server_version_num')::int/10000;",{readonly:true}).trim() !== '17') throw new Error('LOCAL_PERF_POSTGRES_17');
  const timeout = sql(s.DB_URL,"select coalesce((select setting from pg_db_role_setting s cross join lateral unnest(s.setconfig) setting where s.setrole='authenticated'::regrole and setting='statement_timeout=8s' limit 1),'');",{readonly:true}).trim();
  if (timeout !== 'statement_timeout=8s') throw new Error('LOCAL_PERF_TIMEOUT_8S');
  return s;
}
export const functionSnapshotSQL = `select jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,
 'definition',pg_get_functiondef(p.oid),'proacl',p.proacl::text,'proowner',p.proowner::text,
 'owner',pg_get_userbyid(p.proowner),'proconfig',p.proconfig,'prosecdef',p.prosecdef) order by p.oid::regprocedure::text)
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='app_import' or (n.nspname='public' and (p.proname like 'app_import_%' or p.proname in
 ('app_trip_role','app_trip_writable','app_effective_lifecycle','app_current_member_id','app_is_active_member','app_can_edit_trip','app_member_group_ids')));`;
export const functionSnapshot = s => JSON.parse(sql(s.DB_URL,functionSnapshotSQL,{readonly:true}));
export function assertPrivileges(before, after) {
  const metadata = rows => rows.map(p => Object.fromEntries(Object.entries(p).filter(([key]) => key !== 'definition')));
  assert.deepEqual(metadata(after), metadata(before),'LOCAL_PERF_PRIVILEGE_DRIFT');
  for (const f of before.filter(f => f.signature !== 'app_import_read(uuid)')) assert.deepEqual(after.find(a=>a.signature===f.signature),f,'LOCAL_PERF_HELPER_DRIFT');
}
export function perfManifest() {
  const manifest = JSON.parse(readFileSync(join(root,'supabase/phase4a1/perf-only.json'),'utf8'));
  if (manifest.schema !== 1 || manifest.layer !== 'p') throw new Error('LOCAL_PERF_MANIFEST');
  for (const key of ['apply','rollback']) {
    const f = manifest[key];
    if (!/^supabase\/phase4a1\/\d+_import_read_perf(?:\.rollback)?\.sql$/.test(f.path)) throw new Error('LOCAL_PERF_MANIFEST');
    const source = readFileSync(join(root,f.path),'utf8');
    if (createHash('sha256').update(source).digest('hex') !== f.sha256) throw new Error('LOCAL_PERF_MANIFEST_SHA');
    transactionBody(source);
  }
  return manifest;
}
export function perfTransaction(source,baseline,command) {
  if (!['apply','rollback'].includes(command) || !Array.isArray(baseline) || !baseline.length) throw new Error('LOCAL_PERF_TRANSACTION');
  // All verification happens before COMMIT. A failed comparison rolls back DDL.
  const body = transactionBody(source);
  const quote = v => "'"+JSON.stringify(v).replaceAll("'","''")+"'::jsonb";
  const expected = command === 'rollback' ? baseline : baseline.map(f=>({ ...f,definition:null }));
  const select = functionSnapshotSQL.trim().replace(/;$/,'');
  const compare = command === 'rollback' ? `actual is distinct from ${quote(expected)}` :
    `(select jsonb_agg(x-'definition' order by x->>'signature') from jsonb_array_elements(actual) x) is distinct from
     (select jsonb_agg(x-'definition' order by x->>'signature') from jsonb_array_elements(${quote(expected)}) x)`;
  return `begin; select pg_advisory_xact_lock(19482612,41); ${body}
    do $verify$ declare actual jsonb; begin select * into actual from (${select}) s;
    if ${compare} then raise exception 'LOCAL_PERF_SNAPSHOT_MISMATCH'; end if; end $verify$;
    notify pgrst,'reload schema'; commit;`;
}
export function profilingCommand(command) {
  if (!['profile-on','profile-off'].includes(command)) throw new Error('LOCAL_PERF_COMMAND');
  return {args:['exec','-i','--user','postgres','supabase_db_trip-record-local-p','psql','-X','--no-password','-qAt','-v','ON_ERROR_STOP=1','-h','/var/run/postgresql','-p','5432','-U','supabase_admin','-d','postgres','-f','-'],
    input:`do $identity$ begin
      if current_user<>'supabase_admin' or not (select rolsuper from pg_roles where rolname=current_user)
      then raise exception 'LOCAL_PERF_PROFILE_ADMIN_REQUIRED'; end if;
    end $identity$;
    ${command==='profile-on'?"alter system set track_functions='pl';":"alter system reset track_functions;"}
    select pg_reload_conf();`};
}
export function perfSql(o) {
  if (o.layer !== 'p') throw new Error('LOCAL_PERF_LAYER_P_ONLY');
  const s = perfTarget();
  if (['profile-on','profile-off'].includes(o.command)) {
    // Disposable p only; same setting throughout all four benchmark phases.
    // Supabase's postgres login is not a superuser. Use only this exact p
    // container's existing socket administrator; never grant elevated user rights.
    const profile=profilingCommand(o.command);
    run('docker',profile.args,{input:profile.input});
    console.log('PASS LOCAL_PERF_' + o.command.toUpperCase().replace('-','_'));
    return;
  }
  const before = functionSnapshot(s), directory = join(instance('p').directory,'perf-snapshots');
  mkdirSync(directory,{recursive:true,mode:0o700});
  const original = join(directory,'original.json');
  if (o.command === 'status' || o.command === 'snapshot') {
    writeFileSync(join(directory,`${o.command}.json`),JSON.stringify(before,null,2)+'\n',{mode:0o600});
    const m=perfManifest(),digest=sql(s.DB_URL,"select md5(prosrc) from pg_proc where oid='app_import_read(uuid)'::regprocedure;",{readonly:true}).trim();
    const hashes=Object.fromEntries([['original',m.apply],['applied',m.rollback]].map(([state,f])=>[state,readFileSync(join(root,f.path),'utf8').match(/md5\(p.prosrc\)='([a-f0-9]+)'/)[1]]));
    const state=Object.keys(hashes).find(key=>hashes[key]===digest)??'drift';
    console.log(`PASS LOCAL_PERF_${o.command.toUpperCase()} state=${state} functions=${before.length}`);
    return before;
  }
  const m = perfManifest();
  if (o.command === 'apply' && !existsSync(original)) writeFileSync(original,JSON.stringify(before,null,2)+'\n',{mode:0o600,flag:'wx'});
  if (!existsSync(original)) throw new Error('LOCAL_PERF_ORIGINAL_SNAPSHOT_REQUIRED');
  const baseline = JSON.parse(readFileSync(original,'utf8'));
  if (o.command === 'apply') assert.deepEqual(before,baseline,'LOCAL_PERF_BASELINE_DRIFT');
  sql(s.DB_URL,perfTransaction(readFileSync(join(root,m[o.command].path),'utf8'),baseline,o.command));
  const after = functionSnapshot(s);
  assertPrivileges(baseline,after);
  if (o.command === 'rollback') assert.deepEqual(after,baseline);
  writeFileSync(join(directory,`${Date.now()}-${o.command}.json`),JSON.stringify(after,null,2)+'\n',{mode:0o600});
  console.log(`PASS LOCAL_PERF_${o.command.toUpperCase()} privileges=unchanged${o.command==='rollback'?' exact_original=true':''}`);
  return after;
}
entry({url:import.meta.url,run:()=>perfSql(perfArgs())});
