/** Coordinator ONLY; no credentials printed. Installs only isolated 4C.1 new objects. */
import assert from 'node:assert/strict';
import { readFileSync,writeFileSync,existsSync,mkdirSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { perfTarget,perfArgs } from '../local/perf-sql.mjs';
import { entry,sql,instance } from '../local/common.mjs';
const directory=()=>join(instance('p').directory,'ai-connect-evidence');
const base=()=>join(directory(),'baseline.json');
export const baselineSQL=`select jsonb_build_object(
 'functions',(select coalesce(jsonb_agg(jsonb_build_array(n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),pg_get_functiondef(p.oid),p.proacl::text,p.proowner::text) order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),'[]') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname not in ('ai_connect','information_schema') and n.nspname not like 'pg_%' and p.prokind='f' and p.proname not in ('ai_connect_consent','ai_connect_revoke')),
 'policies',(select coalesce(jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname),'[]') from pg_policies p where schemaname<>'ai_connect'),
 'relations',(select coalesce(jsonb_agg(jsonb_build_array(n.nspname,c.relname,c.relacl::text,c.relrowsecurity,c.relforcerowsecurity,c.relowner::text) order by n.nspname,c.relname),'[]') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'),
 'roles',(select coalesce(jsonb_agg(jsonb_build_array(rolname,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolinherit,rolcanlogin) order by rolname),'[]') from pg_roles where rolname not in ('ai_connect_broker','ai_connect_probe'))
 );`;
export function assertReadOnlyDatabase(s) {
 const count=Number(sql(s.DB_URL,"select count(*) from pg_proc where proname in ('ai_ops_p4b2_confirmation','ai_ops_p4b2_execute','ai_ops_p4b2_undo_preview');",{readonly:true}).trim());
 assert.equal(count,0,'4B2_WRITE_FUNCTIONS_MUST_BE_ABSENT');
}
export function connectionSql(command) {
 const s=perfTarget();assertReadOnlyDatabase(s);
 mkdirSync(directory(),{recursive:true,mode:0o700});
 const snapshot=()=>JSON.parse(sql(s.DB_URL,baselineSQL,{readonly:true}));
 if(command==='apply') {
  assert.equal(existsSync(base()),false,'CONNECTION_BASELINE_ALREADY_EXISTS');
  const before=snapshot();writeFileSync(base(),JSON.stringify(before)+'\n',{mode:0o600,flag:'wx'});
  const source=readFileSync(new URL('../../supabase/phase4c1/20261228000300_read_connections.sql',import.meta.url),'utf8');
  sql(s.DB_URL,source);assert.deepEqual(snapshot(),before,'EXISTING_APP_DRIFT');
  sql(s.DB_URL,"notify pgrst,'reload schema';");
 } else if(command==='rollback') {
  assert.ok(existsSync(base()),'BASELINE_REQUIRED');
  const before=JSON.parse(readFileSync(base(),'utf8'));assert.deepEqual(snapshot(),before,'EXISTING_APP_DRIFT');
  sql(s.DB_URL,readFileSync(new URL('../../supabase/phase4c1/20261228000300_read_connections.rollback.sql',import.meta.url),'utf8'));
  assert.deepEqual(snapshot(),before,'EXACT_ROLLBACK_FAILED');
  assert.equal(sql(s.DB_URL,"select count(*) from pg_namespace where nspname='ai_connect';",{readonly:true}).trim(),'0');
  rmSync(base());sql(s.DB_URL,"notify pgrst,'reload schema';");
 } else if(command==='status') {
  const rows=JSON.parse(sql(s.DB_URL,`select jsonb_agg(jsonb_build_object('function',p.proname,'securityDefiner',p.prosecdef,'owner',r.rolname,'superuser',r.rolsuper,'bypassRls',r.rolbypassrls,'acl',p.proacl::text) order by p.proname) from pg_proc p join pg_roles r on r.oid=p.proowner where p.proname in ('ai_connect_consent','ai_connect_revoke');`,{readonly:true}));
  assert.equal(rows?.length,2);assert.ok(rows.every(r=>!r.securityDefiner));
  console.log(JSON.stringify(rows));
 } else throw new Error('COMMAND_REFUSED');
 console.log(`PASS 連線授權 ${command}（既有 App 物件不變）`);
}
entry({url:import.meta.url,run:()=>connectionSql(perfArgs(undefined,['apply','rollback','status']).command)});
