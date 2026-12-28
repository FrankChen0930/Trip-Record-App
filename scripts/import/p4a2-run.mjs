/** Coordinator entrypoint. Explicit diagnostic mode; no automatic fallback or SQL changes. */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { entry, root, run } from '../local/common.mjs';
import { perfTarget, perfManifest, functionSnapshot } from '../local/perf-sql.mjs';
import { productionDirectory, verifiedProduction, productionEnv } from '../local/perf-production.mjs';
import { withPerfLock } from '../local/perf-lock.mjs';
import { failureFields } from '../local/perf-results.mjs';
import { startSampler } from '../local/perf-sampler.mjs';
import { outputTail } from './p4a2-output.mjs';
import { diagnosticMode, assertProductionBackend, assertRoundTarget, getRound, roundPlan, newAttempt, csv, summarizeAttempts } from './p4a2-plan.mjs';

export function driverArgs(args) {
  if (args.length === 1 && args[0] === '--plan') return { plan: true };
  if (args.length === 1 && args[0] === '--check-production') return { check: true };
  const values = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    if (!['--round', '--out', '--mode'].includes(key) || !args[i + 1] || values[key]) throw new Error('LOCAL_PERF_ARGUMENTS');
    values[key] = args[i + 1];
  }
  if (values['--mode'] && values['--mode'] !== 'dev-diagnostic') throw new Error('LOCAL_PERF_ARGUMENTS');
  if (values['--round']?.startsWith('p4b-') && !values['--out']) throw new Error('LOCAL_PERF_ARGUMENTS');
  if (values['--mode'] === 'dev-diagnostic' && !values['--out']) values['--out'] = '/home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev';
  if (!values['--round'] || !values['--out']) throw new Error('LOCAL_PERF_ARGUMENTS');
  const mode = values['--mode'] ? diagnosticMode : 'production';
  return { mode, round: { ...getRound(values['--round'], mode), mode }, output: resolve(values['--out']) };
}
export async function productionCapability() {
  // This older local perf harness supplies no production server flag. The App
  // now rejects that configuration explicitly; keep reporting it as unavailable.
  const { localImportEnabled } = await import('../../lib/import/supabase.ts');
  try {
    return localImportEnabled({ NODE_ENV: 'production', NEXT_PUBLIC_FEATURE_AI_IMPORT: '1', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:55621', NEXT_PUBLIC_LOCAL_AUTH: '' });
  } catch (error) {
    if (error instanceof Error && error.message === 'AI_IMPORT_CONFIGURATION_REQUIRED') return false;
    throw error;
  }
}
export function child(command, args, env, directory) {
  return new Promise((resolveCode, reject) => {
    const p = spawn(command, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const markers = [];
    const record = text => {
      const line = text.trimEnd();
      if (line.length <= 300 && /^(?:PASS |FAIL |LOCAL_)[A-Z0-9_ :.-]+$/.test(line) && markers.length < 100) markers.push(line);
    };
    const stdout = outputTail(record), stderr = outputTail(record);
    p.stdout.on('data', stdout.write); p.stderr.on('data', stderr.write);
    const signal = () => p.kill('SIGTERM');
    process.once('SIGINT', signal); process.once('SIGTERM', signal);
    let errorCode = null;
    p.once('error', error => { errorCode = error.code ?? 'CHILD_SPAWN_ERROR'; });
    // close follows exit/error AND drained pipes; exit alone can lose the error tail.
    p.once('close', (code, exitSignal) => {
      process.removeListener('SIGINT', signal); process.removeListener('SIGTERM', signal);
      try {
        const stdout_tail = stdout.finish(), stderr_tail = stderr.finish();
        const exitCode = errorCode ? 1 : code ?? 1;
        writeFileSync(join(directory, 'execution.json'), JSON.stringify({ exit_code: exitCode, signal: exitSignal, error_code: errorCode, markers, stdout_tail, stderr_tail }, null, 2) + '\n', { mode: 0o600 });
        resolveCode(exitCode);
      } catch (error) { reject(error); }
    });
  });
}
export async function runRound(args = process.argv.slice(2)) {
  const o = driverArgs(args);
  if (o.plan) { console.log(JSON.stringify(roundPlan(), null, 2)); return; }
  if (o.check) { assertProductionBackend(await productionCapability()); console.log('PASS LOCAL_PERF_PRODUCTION_IMPORT'); return; }
  if (o.mode === diagnosticMode) {
    const { runDiagnostic } = await import('./p4a2-diagnostic.mjs');
    return runDiagnostic(o, child);
  }
  // Reject inherited target overrides instead of silently ignoring them.
  const parent = process.env;
  const env = { ...Object.fromEntries(['PATH','HOME','USER','TMPDIR','LANG','TERM','CI','SystemRoot','WSL_DISTRO_NAME','LD_LIBRARY_PATH','FONTCONFIG_FILE'].filter(key => parent[key]).map(key => [key, parent[key]])), LOCAL_LAYER: process.env.LOCAL_LAYER ?? 'p', LOCAL_APP_URL: process.env.LOCAL_APP_URL ?? 'http://127.0.0.1:3200', PERF_MODE: process.env.PERF_MODE ?? 'production' };
  assertRoundTarget(env);
  return withPerfLock(async () => {
    mkdirSync(o.output, { recursive: true, mode: 0o700 });
    const directory = join(o.output, o.round.id);
    mkdirSync(directory, { mode: 0o700 }); // Never overwrite even a blocked/partial round.
    const started_at = new Date().toISOString();
    const capability = await productionCapability();
    if (!capability) {
      for (const device of o.round.devices) {
        const rows = Array.from({ length: 6 }, (_, n) => newAttempt(o.round, device, n));
        writeFileSync(join(directory, `blocked-${device}.csv`), csv(rows), { mode: 0o600 });
        writeFileSync(join(directory, `blocked-${device}.summary.csv`), csv(summarizeAttempts(rows)), { mode: 0o600 });
      }
      writeFileSync(join(directory, 'blocked.json'), JSON.stringify({ round: o.round, started_at, outcome: 'blocked', error_code: 'LOCAL_PERF_PRODUCTION_IMPORT_USES_MOCK', stages: 'not_reached' }, null, 2) + '\n', { mode: 0o600 });
      assertProductionBackend(capability);
    }
    const s = perfTarget(), record = verifiedProduction(); productionEnv(s);
    if (!existsSync(join(productionDirectory(), 'serving'))) throw new Error('LOCAL_PERF_PRODUCTION_NOT_STARTED');
    const start = JSON.parse(readFileSync(join(productionDirectory(), 'start.json'), 'utf8'));
    if (start.build_id !== record.build_id) throw new Error('LOCAL_PERF_ARTIFACT_DRIFT');
    const response = await fetch(`http://127.0.0.1:3200/_next/static/${record.build_id}/_buildManifest.js`, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('LOCAL_PERF_RUNNING_BUILD_ID');
    await response.body?.cancel();
    const snapshot = functionSnapshot(s), manifest = perfManifest();
    const read = snapshot.find(f => f.signature === 'app_import_read(uuid)');
    const expected = readFileSync(join(root, manifest.rollback.path), 'utf8').match(/md5\(p.prosrc\)='([a-f0-9]+)'/)[1];
    const { createHash } = await import('node:crypto');
    // pg_get_functiondef formatting differs: ask catalog for prosrc fingerprint.
    const { sql } = await import('../local/common.mjs');
    if (!read || sql(s.DB_URL, "select md5(prosrc) from pg_proc where oid='app_import_read(uuid)'::regprocedure;", { readonly: true }).trim() !== expected) throw new Error('LOCAL_PERF_REVIEWED_SQL_REQUIRED');
    writeFileSync(join(directory, 'functions.json'), JSON.stringify(snapshot, null, 2) + '\n', { mode: 0o600 });
    writeFileSync(join(directory, 'round.json'), JSON.stringify({ round: o.round, started_at, build: record, mode: 'production', function_sha256: createHash('sha256').update(read.definition).digest('hex') }, null, 2) + '\n', { mode: 0o600 });
    const names = run('docker', ['ps', '--format', '{{.Names}}']).trim().split('\n').filter(n => /^supabase_[a-z0-9_]+_trip-record-local-p$/.test(n));
    const stop = await startSampler(join(directory, 'resources.jsonl'), names);
    const exits = [], summaries = [];
    const collect = (path) => {
      if (existsSync(path)) summaries.push(...summarizeAttempts(JSON.parse(readFileSync(path, 'utf8'))));
    };
    try {
      for (const device of o.round.devices) {
        const output = join(directory, device); mkdirSync(output, { mode: 0o700 });
        exits.push({ device, exit_code: await child(process.execPath, [join(root, 'node_modules/@playwright/test/cli.js'), 'test', '--config=playwright.p4a2.config.ts'], {
          ...env, PERF_ROUND: o.round.id, PERF_OUTPUT: output, LOCAL_PERF_DEVICE: device, PERF_LABEL: 'optimized',
        }, output) });
        collect(join(output, `browser-${device}.attempts.json`));
      }
      // Direct RPC/service pass is sequential and outside all browser timers.
      const benchOutput = join(directory, 'direct'); mkdirSync(benchOutput, { mode: 0o700 });
      const { benchRound } = await import('./bench-real-p4a2.mjs');
      exits.push({ device: 'direct', exit_code: await benchRound(o.round, benchOutput) ? 0 : 1 });
      collect(join(benchOutput, 'attempts.json'));
    } catch (error) {
      writeFileSync(join(directory, 'fatal.json'), JSON.stringify(failureFields(error)) + '\n', { mode: 0o600 });
      throw error;
    } finally {
      await stop();
      writeFileSync(join(directory, 'summary.csv'), csv(summaries), { mode: 0o600 });
      writeFileSync(join(directory, 'completion.json'), JSON.stringify({ ended_at: new Date().toISOString(), exits }, null, 2) + '\n', { mode: 0o600 });
    }
    if (exits.some(e => e.exit_code !== 0)) throw new Error('LOCAL_PERF_ROUND_FAILED');
  });
}
entry({ url: import.meta.url, run: () => runRound() });
