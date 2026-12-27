/** Coordinator-only p migration. No database/network work occurs on import. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { entry, instance, sql } from '../local/common.mjs';
import { perfArgs, perfTarget, functionSnapshot, functionSnapshotSQL } from '../local/perf-sql.mjs';
import { transactionBody } from '../local/local-upgrade.mjs';
import { rlsSnapshotSQL } from '../import/ab-read-sql.mjs';
const manifestURL=new URL('../../supabase/phase4b2/perf-only.json',import.meta.url);
export function confirmationManifest() {
 const m=JSON.parse(readFileSync(manifestURL,'utf8'));
 assert.equal(m.schema,1);assert.equal(m.layer,'p');assert.equal(m.baselineReadMd5,'7abf1fb0324e2c5c0ea49f4d31851ad8');
 for(const key of ['apply','rollback']) {
  assert.match(m[key].path,/^supabase\/phase4b2\/20261228000200_confirmations(?:\.rollback)?\.sql$/);
  const source=readFileSync(new URL('../../'+m[key].path,import.meta.url),'utf8');
  assert.equal(createHash('sha256').update(source).digest('hex'),m[key].sha256);transactionBody(source);
 }
 return m;
}
const quote=v=>"'"+JSON.stringify(v).replaceAll("'","''")+"'::jsonb";
export function confirmationTransaction(source,baseline,policies) {
 const body=transactionBody(source),select=functionSnapshotSQL.trim().replace(/;$/,'');
 return `begin;select pg_advisory_xact_lock(19482612,42);${body}
 do $check$ declare actual jsonb;actual_policies jsonb;begin
 select * into actual from (${select}) s;
 ${rlsSnapshotSQL.replace(/^select /,'select ').replace(/;$/,' into actual_policies;')}
 if actual is distinct from ${quote(baseline)} or actual_policies is distinct from ${quote(policies)} then raise exception 'P4B2_EXISTING_OBJECT_DRIFT';end if;
 end $check$;notify pgrst,'reload schema';commit;`;
}
export const confirmationMetadataSQL=`select p.proname name,md5(p.prosrc) digest,p.prosecdef definer,p.proconfig config,
 owner.rolname owner,owner.rolsuper,owner.rolbypassrls,
 has_function_privilege('authenticated',p.oid,'execute') authenticated,has_function_privilege('anon',p.oid,'execute') anon,
 exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) where grantee=0 and privilege_type='EXECUTE') public_execute
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_roles owner on owner.oid=p.proowner where n.nspname='public' and p.proname like 'ai_ops_p4b2_%' order by p.proname`;
export function assertConfirmationMetadata(rows,m=confirmationManifest()) {
 assert.deepEqual(rows.map(r=>r.name),Object.keys(m.functions).sort());
 for(const r of rows) {
  assert.equal(typeof r.owner,'string');assert.ok(r.owner.length>0);
  assert.equal(typeof r.rolsuper,'boolean');assert.equal(typeof r.rolbypassrls,'boolean');
  assert.ok(r.owner==='postgres' || !r.rolbypassrls,'P4B2_UNEXPECTED_OWNER_BYPASSRLS');
  assert.deepEqual(r,{name:r.name,digest:m.functions[r.name],definer:true,config:['search_path=""'],owner:r.owner,rolsuper:r.rolsuper,rolbypassrls:r.rolbypassrls,authenticated:true,anon:false,public_execute:false});
 }
}
export function confirmationSql(o) {
 if(o.layer!=='p') throw new Error('P4B2_P_ONLY');
 const m=confirmationManifest(),s=perfTarget(),path=join(instance('p').directory,'phase4b2-baseline.json');
 const baseline=functionSnapshot(s),policies=JSON.parse(sql(s.DB_URL,rlsSnapshotSQL,{readonly:true}));
 const read=sql(s.DB_URL,"select md5(prosrc) from pg_proc where oid='app_import_read(uuid)'::regprocedure;",{readonly:true}).trim();
 assert.equal(read,m.baselineReadMd5,'P4B2_REQUIRES_QUERY_B');
 if(o.command==='apply') {
  if(existsSync(path)) assert.deepEqual(JSON.parse(readFileSync(path)),{baseline,policies});
  else writeFileSync(path,JSON.stringify({baseline,policies}),{mode:0o600,flag:'wx'});
  sql(s.DB_URL,confirmationTransaction(readFileSync(m.apply.path,'utf8'),baseline,policies));
 } else if(o.command==='rollback') {
  const saved=JSON.parse(readFileSync(path));assert.deepEqual({baseline,policies},saved);
  sql(s.DB_URL,confirmationTransaction(readFileSync(m.rollback.path,'utf8'),baseline,policies));
 } else if(o.command!=='status') throw new Error('P4B2_COMMAND');
 assert.deepEqual(functionSnapshot(s),baseline);assert.deepEqual(JSON.parse(sql(s.DB_URL,rlsSnapshotSQL,{readonly:true})),policies);
 if(o.command==='rollback') {
  assert.equal(sql(s.DB_URL,"select to_regnamespace('ai_ops_p4b2') is null;",{readonly:true}).trim(),'t');
  assert.deepEqual(JSON.parse(sql(s.DB_URL,`select coalesce(jsonb_agg(r),'[]') from (${confirmationMetadataSQL}) r`,{readonly:true})),[]);
 } else {
  const rows=JSON.parse(sql(s.DB_URL,`select jsonb_agg(r) from (${confirmationMetadataSQL}) r`,{readonly:true}));
  for(const r of rows) console.log(JSON.stringify({function:r.name,owner:r.owner,rolsuper:r.rolsuper,rolbypassrls:r.rolbypassrls}));
  assertConfirmationMetadata(rows,m);
  assert.equal(sql(s.DB_URL,"select has_table_privilege('authenticated','ai_ops_p4b2.confirmations','select');",{readonly:true}).trim(),'f');
 }
 console.log(`PASS P4B2_${o.command.toUpperCase()} baseline=B existing_functions=exact policies=exact`);
}
entry({url:import.meta.url,run:()=>confirmationSql(perfArgs(undefined,['apply','rollback','status']))});
