/** Coordinator-only. No connection on import; same exact p/PG17/8s guards as reviewed tooling. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { entry, instance, sql } from '../local/common.mjs';
import { perfTarget, perfArgs, functionSnapshotSQL } from '../local/perf-sql.mjs';
import { rlsSnapshotSQL } from '../import/ab-read-sql.mjs';
import { transactionBody } from '../local/local-upgrade.mjs';
import { confirmationMetadataSQL } from './write-sql.mjs';
export const permissionSQL=`select jsonb_build_object(
 'functions',(select jsonb_agg(r) from (${confirmationMetadataSQL}) r),
 'schemas',(select jsonb_agg(jsonb_build_object('name',nspname,'owner',pg_get_userbyid(nspowner),'acl',nspacl::text) order by nspname) from pg_namespace where nspname in ('public','app_import','ai_ops_p4b2','ai_ops_p4b3')),
 'chain',(select jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,'owner',pg_get_userbyid(p.proowner),'definer',p.prosecdef,'config',p.proconfig,'acl',p.proacl::text) order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='app_import' and p.proname in ('guard','uid','unchanged')) or (n.nspname='public' and p.proname in ('app_import_access','app_import_read','app_import_prepare','app_import_preview','app_import_history','app_import_apply','app_import_undo','app_destinations_read'))),
 'draft',(select jsonb_agg(jsonb_build_object('owner',pg_get_userbyid(p.proowner),'definer',p.prosecdef,'config',p.proconfig,'acl',p.proacl::text)) from pg_proc p where proname='ai_ops_p4b3_draft'),
 'roles',(select jsonb_agg(jsonb_build_object('name',rolname,'super',rolsuper,'bypass',rolbypassrls,'login',rolcanlogin,'inherit',rolinherit,'createRole',rolcreaterole,'createDB',rolcreatedb,'replication',rolreplication) order by rolname) from pg_roles where rolname in ('postgres','app_import_adapter','ai_ops_p4b3_writer')),
 'memberships',(select jsonb_agg(jsonb_build_object('role',pg_get_userbyid(roleid),'member',pg_get_userbyid(member),'inherit',inherit_option,'set',set_option) order by roleid,member) from pg_auth_members where member in (select oid from pg_roles where rolname in ('app_import_adapter','ai_ops_p4b3_writer'))),
 'objects',(select jsonb_agg(jsonb_build_object('schema',n.nspname,'name',c.relname,'owner',pg_get_userbyid(c.relowner),'acl',c.relacl::text,'rls',c.relrowsecurity,'force',c.relforcerowsecurity) order by n.nspname,c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('ai_ops_p4b2','ai_ops_p4b3','app_import') or (n.nspname='public' and c.relname in ('trips','trip_plans','trip_itinerary','trip_bucket_list'))),
 'policies',(select jsonb_agg(p order by schemaname,tablename,policyname) from pg_policies p where schemaname='public' and tablename in ('trips','trip_plans','trip_itinerary','trip_bucket_list')))`;
export function draftTransaction(source,baseline,policies) {
 const q=v=>"'"+JSON.stringify(v).replaceAll("'","''")+"'::jsonb";
 return `begin;select pg_advisory_xact_lock(19482612,43);${transactionBody(source)}
 do $verify$ declare actual jsonb; rules jsonb; begin
 select * into actual from (${functionSnapshotSQL.replace(/;$/,'')}) s;
 select * into rules from (${rlsSnapshotSQL.replace(/;$/,'')}) s;
 if actual is distinct from ${q(baseline)} or rules is distinct from ${q(policies)} then raise exception 'P4B3_EXISTING_DRIFT'; end if;
 end $verify$;notify pgrst,'reload schema';commit;`;
}
export function draftSql(o) {
 if(o.layer!=='p') throw new Error('P4B3_P_ONLY');
 const s=perfTarget(),path=join(instance('p').directory,'phase4b3-baseline.json');
 const query=text=>JSON.parse(sql(s.DB_URL,text,{readonly:true}));
 const baseline=query(functionSnapshotSQL),policies=query(rlsSnapshotSQL);
 assert.equal(sql(s.DB_URL,"select md5(prosrc) from pg_proc where oid='app_import_read(uuid)'::regprocedure",{readonly:true}).trim(),'7abf1fb0324e2c5c0ea49f4d31851ad8');
 if(o.command==='apply') {
  assert.equal(existsSync(path),false,'P4B3_BASELINE_EXISTS');
  writeFileSync(path,JSON.stringify({baseline,policies,permissions:query(permissionSQL)}),{mode:0o600,flag:'wx'});
  sql(s.DB_URL,draftTransaction(readFileSync('supabase/phase4b3/20261228000300_drafts.sql','utf8'),baseline,policies));
 }else if(o.command==='rollback') {
  const saved=JSON.parse(readFileSync(path,'utf8'));assert.deepEqual({baseline,policies},{baseline:saved.baseline,policies:saved.policies});
  sql(s.DB_URL,draftTransaction(readFileSync('supabase/phase4b3/20261228000300_drafts.rollback.sql','utf8'),baseline,policies));
  assert.deepEqual(query(permissionSQL),saved.permissions,'P4B3_EXACT_PERMISSION_ROLLBACK');
 }else if(o.command!=='status') throw new Error('P4B3_COMMAND');
 const saved=JSON.parse(readFileSync(path,'utf8'));assert.deepEqual(query(functionSnapshotSQL),saved.baseline);assert.deepEqual(query(rlsSnapshotSQL),saved.policies);
 const permissions=query(permissionSQL);
 if(o.command!=='rollback') {
  for(const row of permissions.functions) {assert.equal(row.owner,'ai_ops_p4b3_writer');assert.equal(row.rolsuper,false);assert.equal(row.rolbypassrls,false);assert.equal(row.anon,false);assert.equal(row.public_execute,false);assert.equal(row.authenticated,true);}
  assert.equal(permissions.roles.find(r=>r.name==='ai_ops_p4b3_writer').login,false);
 }
 console.log(JSON.stringify({phase:'P4B3_'+o.command.toUpperCase(),permissions}));
 console.log('PASS P4B3 existing_functions=exact policies=exact authenticated_timeout=8s');
}
entry({url:import.meta.url,run:()=>draftSql(perfArgs(undefined,['apply','rollback','status']))});
