import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { guard, parseArgs, plan, execute, loadLayer } from './common.mjs';
import { main } from './cli.mjs';
const args = ['--target', 'staging', '--project-ref', 'demo-stage', '--forbid-ref', 'demo-prod'];
const env = { STAGING_DATABASE_URL: 'postgresql://postgres:synthetic-password@db.demo-stage.supabase.co:5432/postgres', PATH: '/usr/bin' };
test('staging guard accepts exact direct and pooler refs only', () => {
  const options = parseArgs(args);
  assert.deepEqual(guard(options, env), { ref: 'demo-stage' });
  assert.deepEqual(guard(options, { ...env, STAGING_DATABASE_URL: 'postgresql://postgres.demo-stage:synthetic@aws-0.demo.pooler.supabase.com:6543/postgres' }), { ref: 'demo-stage' });
  for (const url of [
    'postgresql://postgres:synthetic@db.demo-prod.supabase.co/postgres',
    'postgresql://postgres.demo-prod:synthetic@db.demo-stage.supabase.co/postgres',
    'postgresql://postgres:synthetic@db.demo-stage.supabase.co.example.test/postgres',
    'postgresql://postgres:synthetic@localhost/postgres',
    'https://db.demo-stage.supabase.co/postgres',
    'postgresql://postgres:synthetic@db.demo-stage.supabase.co/postgres?host=db.demo-prod.supabase.co',
    'postgresql://postgres.demo-stage:synthetic@demo-prod.pooler.supabase.com/postgres',
  ]) assert.throws(() => guard(options, { ...env, STAGING_DATABASE_URL: url }));
});
test('target, production environment, missing denylist, invalid refs fail closed', () => {
  const options = parseArgs(args);
  assert.throws(() => guard({ ...options, target: 'production' }, env), /TARGET/);
  assert.throws(() => guard(options, { ...env, VERCEL_ENV: 'production' }), /VERCEL_ENV/);
  assert.throws(() => guard({ ...options, forbid: [] }, env), /FORBIDDEN_REFS/);
  assert.throws(() => guard({ ...options, 'project-ref': 'demo-prod' }, env), /FORBIDDEN_REFS/);
  assert.throws(() => guard(options, { ...env, TRIP_RECORD_FORBIDDEN_SUPABASE_REFS: 'demo-stage' }), /FORBIDDEN_REFS/);
  assert.throws(() => guard(options, {}), /STAGING_DATABASE_URL/);
});
test('strict flags reject unknown/duplicate/missing values', () => {
  for (const value of [['--target'], [...args, '--target', 'staging'], [...args, '--confirm', 'yes'], [...args, '--dry-run', '--dry-run']]) assert.throws(() => parseArgs(value), /CLI_ARGUMENTS/);
});
test('manifest plan verifies digests, enforces phase dependency order including appended Phase 4', async () => {
  const a = await plan({ layer: 'legacy_baseline', 'dry-run': true });
  const b = await plan({ layer: 'hotfix_baseline', from: 'legacy_baseline' });
  assert.equal(a.length, 4);
  assert.equal(b.length, 5);
  await assert.rejects(plan({ layer: 'legacy_baseline', from: 'hotfix_baseline' }), /LAYER_ORDER/);
  const c = await plan({ layer: 'upgrade', from: 'hotfix_baseline' });
  assert.equal(c.length, 20);
  assert.equal(c[6].path, 'supabase/phase1/20261226001000_trip_lifecycle.sql');
  assert.ok(c.slice(0, 7).every(entry => entry.path.startsWith('supabase/phase1/')));
  assert.ok(c.slice(7, 12).every(entry => entry.path.startsWith('supabase/phase2/')));
  assert.equal(c[9].path, 'supabase/phase2/20261226000400_pretrip.sql');
  assert.equal(c[10].path, 'supabase/phase2/20261226000500_travel_money.sql');
  assert.equal(c[11].path, 'supabase/phase2/20261226000600_records_archive.sql');
  assert.equal(c[12].path, 'supabase/phase3/20261226000400_import_batches.sql');
  assert.equal(c[13].path, 'supabase/phase3/20261226000500_import_adapter.sql');
  assert.equal(c[14].path, 'supabase/phase4/20261226000010_shared_memos.sql');
  assert.equal(c[15].path, 'supabase/phase4/20261226000100_recycle_bin.sql');
  assert.equal(c[16].path, 'supabase/phase4/20261226000200_destinations.sql');
  assert.equal(c[17].path, 'supabase/phase4/20261226000300_preferences.sql');
  assert.equal(c[18].path, 'supabase/phase4/20261226000400_detailed_transport.sql');
  assert.equal(c[19].path, 'supabase/phase4/20261226000500_lodging_allocation.sql');
  const upgrade = await loadLayer('upgrade');
  assert.equal(upgrade.rollback.shift().path,'supabase/phase4/20261226000500_lodging_allocation.rollback.sql');
  assert.equal(upgrade.rollback.shift().path,'supabase/phase4/20261226000400_detailed_transport.rollback.sql');
  assert.equal(upgrade.rollback.shift().path,'supabase/phase4/20261226000300_preferences.rollback.sql');
  assert.equal(upgrade.rollback[0].path,'supabase/phase4/20261226000200_destinations.rollback.sql');
  assert.equal(upgrade.rollback[1].path, 'supabase/phase4/20261226000100_recycle_bin.rollback.sql');
  assert.equal(upgrade.rollback[2].path, 'supabase/phase4/20261226000010_shared_memos.rollback.sql');
  assert.equal(upgrade.rollback[3].path, 'supabase/phase3/20261226000500_import_adapter.rollback.sql');
  assert.equal(upgrade.rollback[4].path, 'supabase/phase2/20261226000600_records_archive.rollback.sql');
  assert.equal(upgrade.rollback[5].path, 'supabase/phase2/20261226000500_travel_money.rollback.sql');
  assert.equal(upgrade.rollback[6].path, 'supabase/phase2/20261226000400_pretrip.rollback.sql');
  const manifest = await loadLayer('hotfix_baseline');
  assert.ok(manifest.optional[0].after.includes('00600'));
  assert.ok(manifest.optional[0].before.includes('00200'));
  assert.ok(manifest.optional[0].files[0].path.includes('00400'));
  assert.ok(!b.some(entry => entry.path.includes('00400')), 'optional sweep is not applied by default');
  const provenance = JSON.parse(await readFile('supabase/staging/provenance.json', 'utf8'));
  for (const entry of provenance.files) {
    const source = await readFile(entry.source);
    assert.equal(createHash('sha256').update(source).digest('hex'), entry.sha256, `regenerate stale source: ${entry.source}`);
    assert.deepEqual(await readFile(entry.path), source, 'snapshot matches current reconciled tree byte for byte');
  }
});
test('all dry runs avoid psql and reset confirmation; output is file names only', async () => {
  for (const command of ['init', 'reset', 'seed', 'health']) {
    const output = [];
    const code = await main(command, [...args, '--dry-run'], env, {
      report: line => output.push(line), spawn: () => assert.fail('unexpected psql'), confirm: () => assert.fail('unexpected prompt'),
    });
    assert.equal(code, 0);
    assert.ok(output.length);
    assert.ok(output.every(line => /^PASS supabase\/[a-zA-Z0-9_./-]+$/.test(line)));
  }
});
test('guard failure never launches subprocess or leaks URL/password/ref', async () => {
  const output = [];
  assert.equal(await main('init', args, { ...env, VERCEL_ENV: 'production' }, { report: line => output.push(line), spawn: () => assert.fail('unexpected psql') }), 1);
  assert.deepEqual(output, ['FAIL VERCEL_ENV']);
});
test('psql receives connection through environment only, disables startup files and raw diagnostics', () => {
  let called = false;
  assert.equal(execute('select 1;', env, (bin, argv, options) => {
    called = true;
    assert.equal(bin, 'psql');
    assert.ok(argv.includes('-X'));
    assert.ok(argv.includes('ON_ERROR_STOP=1'));
    assert.ok(!argv.join(' ').includes('synthetic-password'));
    assert.equal(options.env.PGDATABASE, env.STAGING_DATABASE_URL);
    assert.equal(options.env.PGSSLMODE, 'require');
    assert.equal(options.input, 'select 1;');
    return { status: 0, stdout: 'synthetic output' };
  }), 'synthetic output');
  assert.ok(called);
  assert.throws(() => execute('select 1;', env, () => ({ status: 1, stderr: env.STAGING_DATABASE_URL })), /^Error: PSQL$/);
});
test('reset confirms before SQL; refusal and nonzero subprocess fail without value diagnostics', async () => {
  const events = [];
  assert.equal(await main('reset', args, env, {
    report: line => events.push(line),
    confirm: async ref => { assert.equal(ref, 'demo-stage'); events.push('CONFIRMED'); },
    spawn: () => { assert.equal(events[0], 'CONFIRMED'); return { status: 0 }; },
  }), 0);
  assert.equal(events.at(-1), 'PASS supabase/staging/reset.sql');
  assert.equal(await main('reset', args, env, {
    report: line => assert.equal(line, 'FAIL RESET_CONFIRMATION'),
    confirm: async () => { throw new Error('RESET_CONFIRMATION'); },
    spawn: () => assert.fail('unexpected psql'),
  }), 1);
  assert.equal(await main('seed', args, env, { report: line => assert.equal(line, 'FAIL PSQL'), spawn: () => ({ status: 1, stderr: 'synthetic-password' }) }), 1);
});
test('health requires explicit machine pass marker, not merely postgres query success', async () => {
  for (const [stdout, expected] of [['', 1], ['STAGING_HEALTH_PASS', 0]]) {
    assert.equal(await main('health', args, env, { report: () => {}, spawn: () => ({ status: 0, stdout }) }), expected);
  }
});
