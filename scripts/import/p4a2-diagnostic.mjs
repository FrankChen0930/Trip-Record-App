/** Explicit development diagnostic. Production remains blocked independently. */
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { root, run, sql } from '../local/common.mjs';
import { perfTarget, perfManifest, functionSnapshot, profilingCommand } from '../local/perf-sql.mjs';
import { withPerfLock } from '../local/perf-lock.mjs';
import { startSampler, startActivitySampler } from '../local/perf-sampler.mjs';
import { assertDevMarker } from '../local/perf-dev-log.mjs';
import { source as trialSource } from './ab-read-sql.mjs';
import { failureFields } from '../local/perf-results.mjs';
import { assertRoundTarget, diagnosticMode, getRound, csv, summarizeAttempts, newAttempt, roundVariant, assertRoundDigest } from './p4a2-plan.mjs';
export function assertDiagnosticRound(round) {
  const expected = { ...getRound(round.id, diagnosticMode), mode: diagnosticMode };
  if (!isDeepStrictEqual(round, expected)) throw new Error('LOCAL_PERF_DIAGNOSTIC_TARGET');
}
export async function runDiagnostic(o, child) {
  const parent = process.env;
  const env = { ...Object.fromEntries(['PATH','HOME','USER','TMPDIR','LANG','TERM','CI','SystemRoot','WSL_DISTRO_NAME','LD_LIBRARY_PATH','FONTCONFIG_FILE'].filter(k => parent[k]).map(k => [k,parent[k]])),
    LOCAL_LAYER: parent.LOCAL_LAYER ?? 'p', LOCAL_APP_URL: parent.LOCAL_APP_URL ?? 'http://127.0.0.1:3200', PERF_MODE: parent.PERF_MODE ?? diagnosticMode };
  assertRoundTarget(env);
  if (env.PERF_MODE !== diagnosticMode) throw new Error('LOCAL_PERF_DIAGNOSTIC_TARGET');
  assertDiagnosticRound(o.round);
  return withPerfLock(async () => {
    mkdirSync(o.output, { recursive: true, mode: 0o700 });
    const directory = join(o.output, o.round.id); mkdirSync(directory, { mode: 0o700 });
    const summaries = [], exits = [], stops = [];
    let target;
    const checkDigest = () => assertRoundDigest(o.round, sql(target.DB_URL, "select md5(prosrc) from pg_proc where oid='app_import_read(uuid)'::regprocedure;", { readonly: true }).trim());
    const save = (file, data) => writeFileSync(join(directory, file), JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
    // Planned evidence exists even when proof/setup fails before Playwright starts.
    for (const device of o.round.devices) {
      const output = join(directory, device); mkdirSync(output, { mode: 0o700 });
      const rows = Array.from({ length: 6 }, (_, i) => newAttempt(o.round, device, i));
      writeFileSync(join(output, `browser-${device}.attempts.json`), JSON.stringify(rows) + '\n', { mode: 0o600 });
      writeFileSync(join(output, `browser-${device}.csv`), csv(rows), { mode: 0o600 });
    }
    save('round.json', { mode: diagnosticMode, variant: roundVariant(o.round), round: o.round, started_at: new Date().toISOString() });
    const control = join(o.output, 'active-round.json'); let active = false;
    try {
      const sha = run('git', ['rev-parse', 'HEAD']).trim();
      assertDevMarker(JSON.parse(readFileSync(join(o.output, 'dev-server.json'), 'utf8')), o.output, sha);
      perfManifest(); // Preserve reviewed artifact SHA checks for every variant.
      if (roundVariant(o.round) === 'B') { trialSource('apply'); trialSource('rollback'); }
      const s = perfTarget(); target = s;
      const functions = functionSnapshot(s), digest = checkDigest();
      const admin = profilingCommand('profile-off').args;
      const track = run('docker', admin, { input: "select current_setting('track_functions');" }).trim();
      if (track !== 'none') throw new Error('LOCAL_PERF_TIMING_PROFILE_MUST_BE_OFF');
      save('functions.json', functions);
      save('round.json', { mode: diagnosticMode, round: o.round, sha, started_at: new Date().toISOString(), variant: roundVariant(o.round), prosrc_md5_before: digest, ...(roundVariant(o.round) === 'A' ? { reviewed_prosrc_md5: digest } : {}), track_functions: track, log_min_duration_statement_changed: false });
      writeFileSync(control, JSON.stringify({ round: o.round.id }), { flag: 'wx', mode: 0o600 }); active = true;
      const names = run('docker', ['ps', '--format', '{{.Names}}']).trim().split('\n').filter(n => /^supabase_[a-z0-9_]+_trip-record-local-p$/.test(n));
      stops.push(await startSampler(join(directory, 'resources.jsonl'), names, diagnosticMode));
      stops.push(await startActivitySampler(join(directory, 'activity.jsonl')));
      for (const device of o.round.devices) {
        const output = join(directory, device);
        exits.push({ device, exit_code: await child(process.execPath, [join(root, 'node_modules/@playwright/test/cli.js'), 'test', '--config=playwright.p4a2.config.ts'], {
          ...env, PERF_ROUND: o.round.id, PERF_OUTPUT: output, LOCAL_PERF_DEVICE: device, PERF_LABEL: 'optimized',
        }, output) });
      }
    } catch (error) { save('blocked.json', { mode: diagnosticMode, stages: 'not_reached_or_partial', ...failureFields(error) }); throw error; }
    finally {
      // Check after failed/partial browser runs too; preserve evidence on drift.
      let guardError;
      if (target) {
        try {
          const after = { variant: roundVariant(o.round), prosrc_md5_after: checkDigest(), outcome: 'success' };
          save('sql-after.json', after);
          const roundFile = join(directory, 'round.json');
          if (existsSync(roundFile)) save('round.json', { ...JSON.parse(readFileSync(roundFile, 'utf8')), prosrc_md5_after: after.prosrc_md5_after });
        }
        catch (error) { guardError = error; save('sql-after.json', { variant: roundVariant(o.round), outcome: 'failure', ...failureFields(error) }); }
      }
      await Promise.all(stops.map(stop => stop()));
      if (active) unlinkSync(control);
      // Empty server output still has explicit round coverage metadata.
      if (!existsSync(join(directory, 'next-dev.jsonl'))) writeFileSync(join(directory, 'next-dev.jsonl'), '', { flag: 'wx', mode: 0o600 });
      for (const device of o.round.devices) summaries.push(...summarizeAttempts(JSON.parse(readFileSync(join(directory, device, `browser-${device}.attempts.json`), 'utf8'))));
      writeFileSync(join(directory, 'summary.csv'), csv(summaries), { mode: 0o600 });
      save('completion.json', { mode: diagnosticMode, ended_at: new Date().toISOString(), exits, variant: roundVariant(o.round), sql_after_outcome: target ? guardError ? 'failure' : 'success' : 'not_reached', statement_logging: 'unchanged; no reset needed' });
      if (guardError) throw guardError;
    }
    if (exits.some(e => e.exit_code !== 0)) throw new Error('LOCAL_PERF_ROUND_FAILED');
  });
}
