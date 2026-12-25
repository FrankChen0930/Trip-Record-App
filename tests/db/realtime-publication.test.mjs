import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bootstrap } from './bootstrap.mjs';
const sql = name => readFile(new URL(`../../supabase/hotfix/${name}`, import.meta.url), 'utf8');
const forward = await sql('20261225000400_realtime_publication.sql');
const rollback = await sql('20261225000400_realtime_publication.rollback.sql');
async function fixture(run) {
  const db = await bootstrap();
  try { await db.exec('create schema app_hotfix_1_0;'); await run(db); } finally { await db.close(); }
}
const tables = async db => (await db.query("select tablename from pg_publication_tables where pubname='supabase_realtime' order by tablename")).rows.map(r => r.tablename);
test('realtime draft removes chosen tables idempotently, preserves unrelated publication and exact rollback subset', async () => fixture(async db => {
  await db.exec('create table public.demo_unrelated(id uuid primary key);');
  const appTables = (await db.query("select tablename from pg_tables where schemaname='public' order by tablename")).rows.map(r => 'public.' + r.tablename);
  await db.exec('create publication supabase_realtime for table ' + appTables.join(','));
  const original = await tables(db);
  const reports = await db.exec(await sql('preflight_readonly.sql'));
  const published = reports.find(r => r.rows?.some(row => 'published' in row));
  assert.equal(published.rows.filter(r => r.published).length, 14);
  assert.ok(published.rows.every(r => r.replica_identity === 'd'));
  // Postcheck also requires the core helpers/ACLs, covered by its existing full fixture test.
  await db.exec(forward); await db.exec(forward);
  assert.deepEqual(await tables(db), ['demo_unrelated']);
  assert.equal((await db.query("select has_table_privilege('authenticated','app_hotfix_realtime_1_0.publication_restore','SELECT') as allowed")).rows[0].allowed, false);
  await db.exec(rollback); await db.exec(rollback);
  assert.deepEqual(await tables(db), original);
  await db.exec(forward);
  assert.deepEqual(await tables(db), ['demo_unrelated']);
}));
test('realtime draft absent publication is safe; later publication creation refuses snapshot drift', async () => fixture(async db => {
  await db.exec(forward); await db.exec(forward); await db.exec(rollback);
  await db.exec('create publication supabase_realtime for table public.trip_expenses;');
  await assert.rejects(db.exec(forward), /REALTIME_PUBLICATION_DRIFT/); await db.exec('rollback');
  assert.deepEqual(await tables(db), ['trip_expenses']);
}));
test('realtime draft refuses all-table publications without changing scope', async () => fixture(async db => {
  await db.exec('create publication supabase_realtime for all tables;');
  await assert.rejects(db.exec(forward), /REALTIME_PUBLICATION_SCOPE_REVIEW_REQUIRED/); await db.exec('rollback');
  assert.equal((await db.query("select puballtables from pg_publication where pubname='supabase_realtime'")).rows[0].puballtables, true);
}));
test('realtime draft refuses schema publications and rollback without a snapshot', async () => fixture(async db => {
  await assert.rejects(db.exec(rollback), /REALTIME_RESTORE_SNAPSHOT_REQUIRED/); await db.exec('rollback');
  await db.exec('create publication supabase_realtime for tables in schema public;');
  await assert.rejects(db.exec(forward), /REALTIME_PUBLICATION_SCOPE_REVIEW_REQUIRED/); await db.exec('rollback');
}));
test('realtime rollback composes with core rollback without CASCADE or losing the independent snapshot', async () => fixture(async db => {
  await db.exec(await sql('20261225000100_hotfix_rls.sql'));
  await db.exec('create publication supabase_realtime for table public.trip_expenses;');
  await db.exec(forward); await db.exec(rollback);
  await db.exec(await sql('20261225000100_hotfix_rls.rollback.sql'));
  assert.deepEqual(await tables(db), ['trip_expenses']);
  assert.equal((await db.query("select to_regnamespace('app_hotfix_1_0') as core")).rows[0].core, 'app_hotfix_1_0');
  assert.equal((await db.query('select count(*)::int as n from app_hotfix_realtime_1_0.publication_restore')).rows[0].n, 1);
}));

test('00400 alone after Dashboard removal restores the exact pre-state without itinerary',async()=>fixture(async db=>{
  await db.exec('create table public.demo_unrelated(id uuid primary key); create publication supabase_realtime for table public.trip_itinerary,public.groups,public.demo_unrelated; alter publication supabase_realtime drop table public.trip_itinerary');
  const before=await tables(db);
  await db.exec(forward); await db.exec(forward);
  assert.deepEqual(await tables(db),['demo_unrelated']);
  assert.deepEqual((await db.query('select tables from app_hotfix_realtime_1_0.publication_restore')).rows[0].tables,['groups']);
  await db.exec(rollback); await db.exec(rollback);
  assert.deepEqual(await tables(db),before);
}));
test('00400 absence emits explicit safe skip NOTICE without creating publication',async()=>fixture(async db=>{
  const notices=[];
  await db.exec(forward,{onNotice:n=>notices.push(n.message)});
  assert.ok(notices.includes('REALTIME_PUBLICATION_ABSENT'));
  assert.equal((await db.query("select count(*)::int n from pg_publication where pubname='supabase_realtime'")).rows[0].n,0);
}));
test('preflight and postcheck distinguish all five publication states without changing catalogs',async()=>fixture(async db=>{
  await db.exec(await sql('20261225000100_hotfix_rls.sql'));
  const states=[
    ['publication absent',null],
    ['not published','create publication supabase_realtime for table public.groups'],
    ['published','create publication supabase_realtime for table public.trip_itinerary'],
    ['all-tables','create publication supabase_realtime for all tables'],
    ['schema-scoped','create publication supabase_realtime for tables in schema public'],
  ];
  for (const [state,setup] of states) {
    await db.exec('drop publication if exists supabase_realtime');
    if(setup) await db.exec(setup);
    const before=await tables(db);
    for (const file of ['preflight_readonly.sql','postcheck_readonly.sql']) {
      const reports=await db.exec(await sql(file));
      const report=reports.flatMap(r=>r.rows??[]).find(r=>r.table_name==='trip_itinerary' && 'publication_status' in r);
      assert.ok(report,`${file}: explicit state row required`);
      assert.equal(report.publication_status,state,file);
      assert.equal(report.published,['published','all-tables','schema-scoped'].includes(state));
      assert.deepEqual(await tables(db),before);
    }
  }
}));
