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
