/** Six attempts per round; direct measurements never join browser medians. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { entry } from '../local/common.mjs';
import { perfTarget } from '../local/perf-sql.mjs';
import { withPerfLock } from '../local/perf-lock.mjs';
import { failureFields } from '../local/perf-results.mjs';
import { timedClient, previewFor } from './bench-real.mjs';
import { candidateFixture, dataSnapshot, clearPreviews } from './real-fixture.mjs';
import { csv, newAttempt, summarizeAttempts } from './p4a2-plan.mjs';
import { driverArgs } from './p4a2-run.mjs';
export async function benchRound(round, directory) {
  if (round.id.startsWith('p4b-')) throw new Error('LOCAL_PERF_BROWSER_ROUND_REQUIRED');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (existsSync(join(directory, 'attempts.csv'))) throw new Error('LOCAL_PERF_EVIDENCE_EXISTS');
  const s = perfTarget(), rows = Array.from({ length: 6 }, (_, n) => ({ ...newAttempt(round, 'direct', n, 'real PostgreSQL 17 + PostgREST'),
    direct_read_outcome: 'not_reached', direct_read_ms: null, preview_prepare_outcome: 'not_reached', preview_prepare_ms: null,
    confirm_prepare_outcome: 'not_reached', confirm_prepare_ms: null, apply_outcome: 'not_reached', apply_ms: null })), rpcRows = [];
  const save = () => {
    writeFileSync(join(directory, 'attempts.csv'), csv(rows), { mode: 0o600 });
    writeFileSync(join(directory, 'attempts.json'), JSON.stringify(rows) + '\n', { mode: 0o600 });
    writeFileSync(join(directory, 'rpc.csv'), csv(rpcRows), { mode: 0o600 });
    writeFileSync(join(directory, 'summary.csv'), csv(summarizeAttempts(rows)), { mode: 0o600 });
  };
  save();
  const read = await candidateFixture(s, round.size), baseline = dataSnapshot(s, read.trip);
  try {
    for (const row of rows) {
      let stage = 'preview', copy;
      row.started_at = new Date().toISOString();
      const record = r => {
        rpcRows.push({ round: round.id, size: round.size, run: row.run, warm: row.warm, stage, ...r });
        const key = r.step === 'app_import_read' && stage === 'direct_read' ? 'direct_read' : r.step === 'app_import_prepare' ? stage === 'preview' ? 'preview_prepare' : 'confirm_prepare' : r.step === 'app_import_apply' && stage === 'confirm' ? 'apply' : null;
        if (key) { row[`${key}_outcome`] = r.outcome; row[`${key}_ms`] = r.real_pg_ms; }
      };
      const measure = async (name, fn, validate = () => {}) => {
        stage = name;
        try {
          const start = performance.now(), result = await fn(), elapsed = performance.now() - start;
          await validate(result);
          row[`${name}_outcome`] = 'success'; row[`${name}_ms`] = elapsed;
          return result;
        } catch (error) {
          const f = failureFields(error);
          row[`${name}_outcome`] = f.outcome; row[`${name}_ms`] = null;
          row[`${name}_error_code`] = f.error_code; row[`${name}_error_message`] = f.error_message;
          return null;
        } finally { save(); }
      };
      try {
        row.setup_outcome = 'success';
        await measure('direct_read', () => timedClient(s, read.owner, record).rpc('app_import_read', { p_trip: read.trip }));
        await measure('preview', () => previewFor(s, read.owner, read.trip, record),
          () => assert.deepEqual(dataSnapshot(s, read.trip), baseline));
        clearPreviews(s, read.trip, read.owner);
        copy = await candidateFixture(s, round.size);
        const before = dataSnapshot(s, copy.trip);
        const prepared = await measure('confirm_preview', () => previewFor(s, copy.owner, copy.trip, record),
          () => assert.deepEqual(dataSnapshot(s, copy.trip), before));
        if (!prepared) continue;
        const refs = prepared.preview.confirmableRefs.slice(0, 3); assert.equal(refs.length, 3);
        let applied;
        const receipt = await measure('confirm', () => prepared.service.apply(prepared.who, prepared.preview, refs, prepared.preview.hash), receipt => {
          assert.equal(receipt.createdIds.length, 3);
          applied = dataSnapshot(s, copy.trip);
          const old = new Set(before.candidates.map(c => c.id));
          const added = applied.candidates.filter(c => !old.has(c.id)); row.write_diff = added.length;
          assert.equal(added.length, 3); assert.equal(applied.candidates.length, round.size + 3);
          assert.deepEqual(applied.candidates.filter(c => old.has(c.id)), before.candidates);
          for (const key of ['votes', 'memos', 'plans', 'itinerary']) assert.deepEqual(applied[key], before[key]);
        });
        if (!receipt) continue;
        await measure('resend', () => prepared.service.apply(prepared.who, prepared.preview, refs, prepared.preview.hash), replay => {
          assert.deepEqual(replay, receipt);
          const after = dataSnapshot(s, copy.trip); row.replay_diff = after.candidates.length - applied.candidates.length;
          assert.deepEqual(after, applied);
        });
      } catch (error) {
        const f = failureFields(error); row.setup_outcome = 'failure'; row.setup_error_code = f.error_code; row.setup_error_message = f.error_message;
      } finally {
        try {
          if (copy) await copy.cleanup();
          clearPreviews(s, read.trip, read.owner); row.cleanup_outcome = 'success';
        } catch (error) {
          const f = failureFields(error); row.cleanup_outcome = 'failure'; row.cleanup_error_code = f.error_code; row.cleanup_error_message = f.error_message; throw error;
        } finally { row.ended_at = new Date().toISOString(); save(); }
      }
    }
  } finally { await read.cleanup(); save(); }
  return rows.every(row => row.setup_outcome === 'success' && ['direct_read', 'preview', 'confirm_preview', 'confirm', 'resend'].every(stage => row[`${stage}_outcome`] === 'success'));
}
entry({ url: import.meta.url, run: () => withPerfLock(async () => {
  const o = driverArgs(process.argv.slice(2));
  if (!o.round || !await benchRound(o.round, o.output)) throw new Error('LOCAL_PERF_DIRECT_FAILED');
}) });
