import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from 'pg';
export const root = fileURLToPath(new URL('../../', import.meta.url));
/** Preserve function bodies; only a complete, outer migration transaction may be removed. */
export function transactionSql(sql) {
  const leading = /^(\s*(?:(?:--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)\s*)*)begin\s*;/i;
  const trailing = /commit\s*;\s*(?:--[^\n]*(?:\n|$)\s*)*$/i;
  if (leading.test(sql) && trailing.test(sql)) sql = sql.replace(leading,'$1').replace(trailing,'');
  const outside = sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|\$(\w*)\$[\s\S]*?\$\1\$|'(?:''|[^'])*'|"(?:""|[^"])*"/g,' ');
  if (outside.split(';').some(statement => /^\s*(?:begin|commit|rollback|abort|end|start\s+transaction|prepare\s+transaction)\b/i.test(statement))) throw new Error('STEP_TRANSACTION_CONTROL_REFUSED');
  return sql;
}
export function argumentsFor(args) {
  const result = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--app-only') result.appOnly = true;
    else if (['--target-url','--confirm','--owner-user-id'].includes(args[i]) && args[i + 1] && !args[i + 1].startsWith('--')) result[args[i++].slice(2)] = args[i];
    else if (i === 0 && ['inventory','plan','apply','verify'].includes(args[i])) result.mode = args[i];
    else throw new Error('INVALID_ARGUMENTS');
  }
  if (!result.mode || !result['target-url']) throw new Error('EXPLICIT_TARGET_URL_REQUIRED');
  const url = new URL(result['target-url']);
  if (!['postgres:','postgresql:'].includes(url.protocol) || !url.hostname || !url.username || url.pathname.length < 2 || [...url.searchParams.keys()].some(k => k !== 'sslmode')) throw new Error('INVALID_TARGET_URL');
  if (result.confirm !== `TRAVEL RECORD ${result.mode.toUpperCase()}`) throw new Error('TYPED_CONFIRMATION_REQUIRED');
  if (result.mode === 'apply' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(result['owner-user-id'] ?? '')) throw new Error('OWNER_USER_ID_REQUIRED');
  return result;
}
export async function loadSteps({ appOnly = false } = {}) {
  const manifest = JSON.parse(await readFile(resolve(root,'supabase/production/manifest.json'),'utf8'));
  const steps = [];
  for (const entry of manifest.steps.filter(s => !appOnly || !s.dependsOn)) {
    const sql = await readFile(resolve(root,entry.path),'utf8');
    const sha256 = createHash('sha256').update(sql).digest('hex');
    if (!entry.sha256 || sha256 !== entry.sha256) throw new Error(`STEP_HASH_MISMATCH:${entry.id}`);
    steps.push({ ...entry, sql: transactionSql(sql), sha256 });
  }
  return steps;
}
export const inventoryQueries = {
  columns: `select table_schema,table_name,column_name,data_type,is_nullable,column_default from information_schema.columns where table_schema in ('public','auth','storage') or (left(table_schema,4)='app_' or left(table_schema,3)='ai_') order by 1,2,ordinal_position`,
  constraints: `select n.nspname,c.relname,con.conname,pg_get_constraintdef(con.oid) definition from pg_constraint con join pg_class c on c.oid=con.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','storage') order by 1,2,3`,
  policies: `select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies where schemaname in ('public','storage') order by 1,2,3`,
  acl: `select n.nspname,c.relname,c.relkind,c.relrowsecurity,c.relacl::text from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','auth','storage') or (left(n.nspname,4)='app_' or left(n.nspname,3)='ai_') order by 1,2`,
  routines: `select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args,p.prosecdef,p.proacl::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' or (left(n.nspname,4)='app_' or left(n.nspname,3)='ai_') order by 1,2,3`,
  extensions: `select extname,nspname from pg_extension e join pg_namespace n on n.oid=e.extnamespace order by 1`,
  // node-pg leaves name[] as a string; JSON preserves column order and NULL as arrays/null.
  publication: `select pubname,schemaname,tablename,array_to_json(attnames) as attnames,rowfilter from pg_publication_tables order by pubname,schemaname,tablename`,
  roles: `select rolname,rolsuper,rolbypassrls,rolcanlogin from pg_roles order by rolname`,
};
export async function preconditions(db, ownerUserId) {
  // Catalog/aggregate only. No identifiers or application contents leave the connection.
  const { rows: [r] } = await db.query(`select
    (select count(*)::int from pg_tables where schemaname='public') tables,
    (select count(*)::int from (select itinerary_id,member_name from public.trip_member_ticket_status where itinerary_id is not null group by 1,2 having count(*)>1) d) duplicate_tickets,
    (select count(*)::int from public.trip_expenses where amount is null or amount::text in ('NaN','Infinity','-Infinity') or abs(amount)>=92233720368547758) invalid_amounts,
    (select count(*)::int from public.trips where group_id is null) orphan_trips,
    (select count(*)::int from storage.buckets where id in ('trip-photos','trip-covers') and not public) private_buckets,
    (select relrowsecurity from pg_class where oid='storage.objects'::regclass) storage_rls`);
  const started = (await db.query("select to_regclass('app_upgrade.progress') is not null started")).rows[0].started;
  if (!started || !(await db.query('select exists(select 1 from app_upgrade.progress) done')).rows[0].done) {
    const expected = JSON.parse(await readFile(resolve(root,'supabase/production/expected-columns.json'),'utf8'));
    const columns = (await db.query("select table_name,column_name,data_type,is_nullable from information_schema.columns where table_schema='public' order by table_name,column_name")).rows;
    if (JSON.stringify(columns) !== JSON.stringify(expected)) throw new Error('PRECONDITIONS_COLUMN_DRIFT');
  }
  if ((!started && r.tables !== 13) || r.duplicate_tickets || r.invalid_amounts || r.orphan_trips || r.private_buckets !== 2 || !r.storage_rls) throw new Error('PRECONDITIONS_FAILED');
  if (ownerUserId) {
    const { rows: [m] } = await db.query('select count(*)::int n from public.trip_members m join auth.users u on u.id=m.user_id where m.user_id=$1', [ownerUserId]);
    if (m.n !== 1) throw new Error('OWNER_BINDING_REQUIRED');
  }
  return r;
}
export async function applySteps(db, steps, ownerUserId, report = console.log) {
  const execute = sql => db.exec ? db.exec(sql) : db.query(sql);
  steps = steps.map(step => ({ ...step, sql: transactionSql(step.sql) }));
  // A session lock covers the ledger and every step; SQL never reconnects mid-transaction.
  if (!(await db.query("select pg_try_advisory_lock(728104,1) ok")).rows[0].ok) throw new Error('UPGRADE_ALREADY_RUNNING');
  try {
    await preconditions(db, ownerUserId);
    await execute(`begin; create schema if not exists app_upgrade;
      revoke all on schema app_upgrade from public,anon,authenticated;
      create table if not exists app_upgrade.progress(id text primary key,sha256 text not null,applied_at timestamptz not null default now());
      revoke all on app_upgrade.progress from public,anon,authenticated; commit;`);
    const applied = (await db.query('select id,sha256 from app_upgrade.progress order by applied_at,id')).rows;
    if (applied.some(a => !steps.some(s => s.id === a.id && s.sha256 === a.sha256))) throw new Error('APPLIED_HISTORY_MISMATCH');
    if (!steps.slice(0,applied.length).every(s => applied.some(a => a.id === s.id))) throw new Error('APPLIED_ORDER_MISMATCH');
    let pendingSeen = false;
    for (const step of steps) {
      if (applied.some(a => a.id === step.id)) {
        if (pendingSeen) throw new Error('APPLIED_ORDER_MISMATCH');
        report(`SKIP ${step.id}`); continue;
      }
      pendingSeen = true;
      await db.query('begin');
      try {
        await execute("set local lock_timeout='5s'; set local statement_timeout='120s'");
        await db.query("select set_config('app_upgrade.owner_user_id',$1,true)",[ownerUserId]);
        await execute(step.sql);
        await db.query('insert into app_upgrade.progress(id,sha256) values($1,$2)',[step.id,step.sha256]);
        await db.query('commit'); report(`APPLIED ${step.id}`);
      } catch (error) { await db.query('rollback'); throw Object.assign(new Error(`STEP_FAILED:${step.id}`), { code: error.code }); }
    }
  } finally { await db.query('select pg_advisory_unlock(728104,1)'); }
}
export async function verify(db, steps) {
  for (const step of steps) {
    const { rows } = await db.query('select sha256 from app_upgrade.progress where id=$1',[step.id]);
    if (rows[0]?.sha256 !== step.sha256) throw new Error(`VERIFY_HISTORY:${step.id}`);
  }
  const { rows: [r] } = await db.query(`select
    exists(select 1 from public.trip_members where platform_role='owner' and status='active') owner,
    not exists(select 1 from public.trip_expenses where amount_minor is null or (currency='TWD' and amount_minor<>round(amount*100)::bigint)) amounts,
    not exists(select 1 from pg_policies where schemaname='storage' and policyname in ('phase1_media_pending','trip_record_emergency_lockdown')) media_switch,
    not exists(select 1 from pg_tables where schemaname='public' and not rowsecurity) rls,
    not has_table_privilege('anon','public.trips','select') anon_closed,
    (select count(*)=2 from storage.buckets where id in ('trip-covers','trip-photos') and not public) private_buckets`);
  if (Object.values(r).some(v => v !== true)) throw new Error('VERIFY_FAILED');
  return r;
}
export async function main(args = process.argv.slice(2)) {
  const opts = argumentsFor(args);
  // Plan reads files only, but still requires explicit target + typed scope.
  const steps = opts.mode === 'inventory' ? [] : await loadSteps(opts);
  if (opts.mode === 'plan') { for (const s of steps) console.log(`${s.id} ${s.path} ${s.sha256}`); return; }
  const db = new Client({ connectionString: opts['target-url'], connectionTimeoutMillis: 8000 });
  db.on('error', () => {});
  try {
    await db.connect();
    if (opts.mode === 'inventory') {
      await db.query('begin read only');
      for (const [name, sql] of Object.entries(inventoryQueries)) console.log(JSON.stringify({ name, rows: (await db.query(sql)).rows }));
      console.log(JSON.stringify({ preconditions: await preconditions(db) }));
      await db.query('commit');
    } else if (opts.mode === 'apply') await applySteps(db,steps,opts['owner-user-id']);
    else { await db.query('begin read only'); console.log(JSON.stringify(await verify(db,steps))); await db.query('commit'); }
  } finally { await db.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => {
  // PostgreSQL errors can contain SQL data and connection URLs. Print only our fixed codes.
  const safe = /^(EXPLICIT_|TYPED_|INVALID_|OWNER_|STEP_|APPLIED_|PRECONDITIONS_|UPGRADE_|VERIFY_)/.test(error.message) ? error.message : 'UPGRADE_REFUSED';
  console.error(safe); process.exitCode=1;
});
