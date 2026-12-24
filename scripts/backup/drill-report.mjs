import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { entry, refuse, writeJson, cleanToolEnv } from './common.mjs';
import { TABLES, BASELINE, parseCopy } from './dump-inspect.mjs';
export function sanitizeRestoreErrors(text) {
  const identifiers=[];
  for (const line of text.split('\n')) {
    const m=/from TOC entry (\d+); (\d+) (\d+) /.exec(line);
    if (m) identifiers.push({toc:Number(m[1]),catalog_oid:Number(m[2]),object_oid:Number(m[3])});
  }
  return {error_count:text.split('\n').filter(l=>/pg_restore: error:/.test(l)).length,object_identifiers:identifiers};
}
export function buildDrillReport(metrics, errors, {restoreStatus=0,preserve=false,authStubCount=0}={}) {
  const table_set_matches=TABLES.every(t=>Object.hasOwn(metrics.counts,t)) && Object.keys(metrics.counts).length===13;
  const baseline_matches=Object.entries(BASELINE).every(([t,n])=>metrics.counts[t]===n);
  const fk_clean=metrics.foreign_keys.every(f=>f.orphan_rows===0 && f.validated);
  const sequences_valid=metrics.sequences.every(s=>s.position_ok);
  const passed=restoreStatus===0 && errors.error_count===0 && table_set_matches && baseline_matches && fk_clean && sequences_valid;
  return {version:1,status:passed?'PASS':'REVIEW',scope:'public-only; auth IDs are dependency stubs, not restored accounts',owner_acl:preserve?'preserved':'omitted',auth_dependency_stubs:authStubCount,restore_exit_status:restoreStatus,table_set_matches,baseline_matches,fk_clean,sequences_valid,...metrics,restore_errors:errors};
}
const qi=s=>'"'+s.replaceAll('"','""')+'"';
export function foreignKeyQuery(f) {
  if (!f.columns.length || f.columns.length!==f.ref_columns.length) refuse('Invalid FK metadata');
  const nonnull=f.columns.map(c=>'c.'+qi(c)+' IS NOT NULL');
  const match=f.columns.map((c,i)=>'p.'+qi(f.ref_columns[i])+' = c.'+qi(c)).join(' AND ');
  const missing=`NOT EXISTS (SELECT 1 FROM ${qi(f.ref_schema)}.${qi(f.ref_table)} p WHERE ${match})`;
  const condition=f.match_type==='f'?`((${nonnull.join(' OR ')}) AND (NOT (${nonnull.join(' AND ')}) OR ${missing}))`:`(${nonnull.join(' AND ')}) AND ${missing}`;
  return `SELECT count(*)::bigint FROM ${qi(f.schema)}.${qi(f.table)} c WHERE ${condition}`;
}
export function jsonQuery(sql) { return `SELECT to_json(q.value) FROM (${sql}) AS q(value)`; }
export function metricsQuery() {
  return `SELECT json_build_object(
    'table_names',(SELECT coalesce(json_agg(tablename ORDER BY tablename),'[]') FROM pg_tables WHERE schemaname='public'),
    'foreign_keys',(SELECT coalesce(json_agg(json_build_object('oid',c.oid,'schema',n.nspname,'table',t.relname,'ref_schema',rn.nspname,'ref_table',rt.relname,'validated',c.convalidated,'match_type',c.confmatchtype,
      'columns',(SELECT json_agg(a.attname ORDER BY x.ord) FROM unnest(c.conkey) WITH ORDINALITY x(attnum,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=x.attnum),
      'ref_columns',(SELECT json_agg(a.attname ORDER BY x.ord) FROM unnest(c.confkey) WITH ORDINALITY x(attnum,ord) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=x.attnum))),'[]') FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace JOIN pg_class rt ON rt.oid=c.confrelid JOIN pg_namespace rn ON rn.oid=rt.relnamespace WHERE c.contype='f' AND n.nspname='public'),
    'sequence_refs',(SELECT coalesce(json_agg(json_build_object('schema',ns.nspname,'sequence',s.relname,'table',t.relname,'column',a.attname)),'[]') FROM pg_class s JOIN pg_namespace ns ON ns.oid=s.relnamespace JOIN pg_depend d ON d.objid=s.oid AND d.deptype IN ('a','i') JOIN pg_class t ON t.oid=d.refobjid JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=d.refobjsubid WHERE s.relkind='S' AND ns.nspname='public' AND d.classid='pg_class'::regclass AND d.refclassid='pg_class'::regclass),
    'sequence_count',(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='S' AND n.nspname='public'),
    'indexes',(SELECT count(*) FROM pg_indexes WHERE schemaname='public'),
    'invalid_indexes',(SELECT count(*) FROM pg_index i JOIN pg_class t ON t.oid=i.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND NOT i.indisvalid),
    'constraints',(SELECT count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public'),
    'constraints_not_validated',(SELECT count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public' AND NOT c.convalidated),
    'functions',(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'),
    'triggers',(SELECT count(*) FROM pg_trigger g JOIN pg_class t ON t.oid=g.tgrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND NOT g.tgisinternal),
    'extensions',(SELECT count(*) FROM pg_extension),
    'rls_enabled',(SELECT count(*) FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND t.relkind='r' AND t.relrowsecurity),
    'rls_forced',(SELECT count(*) FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND t.relkind='r' AND t.relforcerowsecurity),
    'grants',(SELECT json_build_object('table_privileges',count(*),'anon',count(*) FILTER(WHERE grantee='anon'),'authenticated',count(*) FILTER(WHERE grantee='authenticated'),'service_role',count(*) FILTER(WHERE grantee='service_role')) FROM information_schema.table_privileges WHERE table_schema='public'),
    'dependencies',(SELECT json_build_object('auth',count(*) FILTER(WHERE coalesce(rn.nspname,r.schema)='auth'),'storage',count(*) FILTER(WHERE coalesce(rn.nspname,r.schema)='storage'))
      FROM pg_depend d CROSS JOIN LATERAL pg_identify_object(d.classid,d.objid,d.objsubid) o
      CROSS JOIN LATERAL pg_identify_object(d.refclassid,d.refobjid,d.refobjsubid) r
      LEFT JOIN pg_namespace rn ON d.refclassid='pg_namespace'::regclass AND rn.oid=d.refobjid WHERE o.schema='public')
  )`;
}
export async function main() {
  const [action,dir,status,preserve]=process.argv.slice(2);
  if (action==='errors') {
    let text='';for await (const c of process.stdin) {text+=c; if(text.length>16*1024*1024) refuse('Restore diagnostics limit');}
    await writeJson(join(dir,'restore-errors.json'),sanitizeRestoreErrors(text));return;
  }
  if (action==='auth-stubs') {
    const ids=new Set();
    await parseCopy(createInterface({input:process.stdin,crlfDelay:Infinity}),(t,row)=> {
      if(t==='trip_members' && row.user_id) {
        if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(row.user_id)) refuse('Invalid auth dependency UUID');
        ids.add(row.user_id);
      }
    },{requireTables:['trip_members'],requireColumns:{trip_members:['user_id']}});
    // UUID-only dependency stubs; never print to console. Piped directly to local psql.
    for (const id of ids) process.stdout.write(`INSERT INTO auth.users(id) VALUES ('${id}') ON CONFLICT DO NOTHING;\n`);
    return;
  }
  const env={...cleanToolEnv(),PGHOST:process.env.PGHOST,PGPORT:process.env.PGPORT,PGUSER:process.env.PGUSER,PGDATABASE:'drill',PGPASSFILE:'/dev/null',PGSSLMODE:'disable'};
  if (!env.PGHOST?.startsWith('/') || !/^\d+$/.test(env.PGPORT??'')) refuse('Local unix socket required');
  const query=sql=> {
    const p=spawnSync('/usr/lib/postgresql/17/bin/psql',['-X','-w','-At','-v','ON_ERROR_STOP=1','-c',jsonQuery(sql)],{env,encoding:'utf8',maxBuffer:8*1024*1024});
    if(p.status!==0) refuse('Local aggregate query failed');
    return JSON.parse(p.stdout.trim());
  };
  if(action!=='report') refuse('Unknown drill action');
  const raw=query(metricsQuery()),counts={};
  // Never disclose unexpected relation names in reports.
  let unexpected_tables=0;
  for (const t of raw.table_names) {
    if(TABLES.includes(t)) counts[t]=query(`SELECT count(*)::bigint FROM public.${qi(t)}`);
    else unexpected_tables++;
  }
  const foreign_keys=raw.foreign_keys.map(f=>({oid:f.oid,validated:f.validated,orphan_rows:query(foreignKeyQuery(f))}));
  const sequences=raw.sequence_refs.map((s,i)=>({ordinal:i+1,position_ok:query(`SELECT COALESCE((SELECT last_value FROM ${qi(s.schema)}.${qi(s.sequence)}) > (SELECT max(${qi(s.column)}) FROM public.${qi(s.table)}) OR ((SELECT last_value FROM ${qi(s.schema)}.${qi(s.sequence)}) = (SELECT max(${qi(s.column)}) FROM public.${qi(s.table)}) AND (SELECT is_called FROM ${qi(s.schema)}.${qi(s.sequence)})),true)`)}));
  const {table_names: _tables,foreign_keys: _fks,sequence_refs: _refs,...aggregates}=raw;
  void _tables; void _fks; void _refs;
  const authStubCount=query('SELECT count(*)::bigint FROM auth.users');
  const errors=JSON.parse(await readFile(join(dir,'restore-errors.json'),'utf8'));
  const report=buildDrillReport({...aggregates,counts,unexpected_tables,foreign_key_count:foreign_keys.length,foreign_keys,sequences},errors,{restoreStatus:Number(status),preserve:preserve==='true',authStubCount});
  if (raw.sequence_count!==sequences.length) report.sequences_valid=false;
  if (unexpected_tables || raw.invalid_indexes || raw.constraints_not_validated || !report.sequences_valid) report.status='REVIEW';
  await writeJson(join(dir,'restore-drill.json'),report);
  await writeFile(join(dir,'restore-drill.md'),'# Public restore drill\n\n```json\n'+JSON.stringify(report,null,2)+'\n```\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify(report));
  if(report.status!=='PASS') process.exitCode=2;
}
entry(import.meta,main);
