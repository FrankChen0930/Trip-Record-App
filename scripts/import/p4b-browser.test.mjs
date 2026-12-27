import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { driverArgs } from './p4a2-run.mjs';
import { assertDiagnosticRound } from './p4a2-diagnostic.mjs';
import { diagnosticMode, p4bRounds, getRound, roundPlan, newAttempt, summarizeAttempts, csv, assertRoundDigest, readDigests, requiredStages } from './p4a2-plan.mjs';
import { conditionReply, conditionTrip } from './p4b-browser-fixture.mjs';
import { manifest, source } from './ab-read-sql.mjs';

test('B browser rounds opt in by exact ID, diagnostic mode, desktop, explicit new evidence directory', () => {
  const ids = ['p4b-50-clean', 'p4b-50-after', 'p4b-200-clean', 'p4b-200-after', 'p4b-flow'];
  assert.deepEqual(p4bRounds().map(r => r.id), ids);
  assert.equal(roundPlan().length, 6); assert.equal(roundPlan(diagnosticMode).length, 3);
  for (const id of ids) {
    const { round } = driverArgs(['--mode', 'dev-diagnostic', '--round', id, '--out', '/tmp/synthetic-p4b']);
    assertDiagnosticRound(round);
    assert.equal(round.variant, 'B'); assert.equal(round.attempts, 6);
    assert.deepEqual(round.devices, ['desktop-chromium']);
    assert.equal(round.priorImports, id.endsWith('-after') ? 5 : 0);
    assert.equal(round.size, id.includes('200') ? 200 : 50);
    for (const bad of [{ variant: 'A' }, { priorImports: 1 }, { scenario: 'other' }, { devices: ['mobile-pixel'] }, { attempts: 5 }, { size: 51 }, { mode: 'production' }]) {
      assert.throws(() => assertDiagnosticRound({ ...round, ...bad }));
    }
    assert.throws(() => getRound(id));
    assert.throws(() => driverArgs(['--round', id, '--out', '/tmp/synthetic-p4b']));
    assert.throws(() => driverArgs(['--mode', 'dev-diagnostic', '--round', id]));
    const rows = Array.from({ length: 6 }, (_, i) => newAttempt(round, 'desktop-chromium', i));
    assert.deepEqual(rows.map(r => r.warm), [false, true, true, true, true, true]);
    assert.ok(rows.every(r => r.variant === 'B' && r.prior_imports === round.priorImports));
    const summary = summarizeAttempts(rows);
    assert.ok(summary.every(r => r.variant === 'B'));
    assert.ok(summary.filter(r => r.stage === 'confirm_preview').every(r => r.applicable === (id !== 'p4b-flow')));
    assert.match(csv(rows), /"B"/);
    assert.deepEqual(requiredStages(round), id === 'p4b-flow' ? ['preview', 'confirm', 'resend'] : ['preview', 'confirm_preview', 'confirm', 'resend']);
    assert.equal(rows[0].confirm_preview_applicable, id !== 'p4b-flow');
  }
  for (const id of ['p4b-5-clean', 'p4b-050-clean', 'p4b-50-after/extra', 'p4b-flow-after', '../p4b-flow']) assert.throws(() => getRound(id, diagnosticMode));
});

test('exact live digest guard never accepts A for B or B for reviewed rounds (before and after)', () => {
  assert.equal(readDigests.A, manifest.reviewed_md5); assert.equal(readDigests.B, manifest.candidate_md5);
  source('apply'); source('rollback'); // Verify committed SHA pins as well.
  const rounds = [...p4bRounds(), ...roundPlan(diagnosticMode), getRound('50-resend', diagnosticMode), getRound('200-resend', diagnosticMode)];
  for (const r of rounds) {
    const round = { ...r, mode: diagnosticMode }, expected = r.variant === 'B' ? 'B' : 'A';
    for (const boundary of ['before', 'after']) {
      assert.equal(assertRoundDigest(round, readDigests[expected]), readDigests[expected], boundary);
      for (const digest of [readDigests[expected === 'B' ? 'A' : 'B'], '', '93ce45a531e0350117550e503aef3a17', readDigests[expected] + '\n']) {
        assert.throws(() => assertRoundDigest(round, digest), /LOCAL_PERF_SQL_VARIANT_REQUIRED/);
      }
    }
    assert.equal(newAttempt(round, r.devices[0], 0).variant, expected);
  }
  const production = getRound('50-r1');
  assertRoundDigest(production, readDigests.A);
  assert.throws(() => assertRoundDigest(production, readDigests.B));
});

test('after precondition makes exactly five sequential imports on one trip, recording partial progress', async () => {
  const f = { trip: 'synthetic-trip' }, events = [], calls = [];
  let candidates = 50, batches = 0, changes = 0;
  const deps = {
    dataVolume: (_s, trip) => { assert.equal(trip, f.trip); return { candidates, batches, changes }; },
    importThree: async (_s, fixture, batch) => {
      assert.equal(fixture, f); assert.equal(batch, calls.length); calls.push(batch);
      candidates += 3; batches++; changes += 3;
    },
  };
  await conditionTrip({}, f, 0, e => events.push(e), deps); assert.equal(calls.length, 0);
  await conditionTrip({}, f, 5, e => events.push(e), deps);
  assert.deepEqual(calls, [0, 1, 2, 3, 4]);
  assert.equal(events.at(-1).after.candidates, 65); assert.equal(events.at(-1).after.batches, 5); assert.equal(events.at(-1).after.changes, 15);
  const names = Array.from({ length: 5 }, (_, n) => JSON.parse(conditionReply(n)).candidates.map(c => c.name)).flat();
  assert.equal(new Set(names).size, 15);
  await assert.rejects(conditionTrip({}, f, 1, () => {}, deps));
  for (const key of ['candidates', 'batches', 'changes']) {
    const state = { candidates: 0, batches: 0, changes: 0 };
    await assert.rejects(conditionTrip({}, f, 5, () => {}, {
      dataVolume: () => ({ ...state }),
      importThree: async () => { state.candidates += 3; state.batches++; state.changes += 3; state[key]--; },
    }));
  }
  for (const batch of [-1, 5, 0.5]) assert.throws(() => conditionReply(batch));
  const partial = [];
  await assert.rejects(conditionTrip({}, f, 5, e => partial.push(e), { ...deps, importThree: async (...args) => {
    if (args[2] === 2) throw new Error('synthetic timeout');
    candidates += 3; batches++; changes += 3;
  } }), /synthetic timeout/);
  assert.equal(partial.length, 2);
});

test('precondition replies remain distinct through the real planner and leave A08 fully confirmable', async () => {
  const { ImportService } = await import('../../lib/import/service.ts');
  const { InMemoryImportRepository, MockImportAuthorizer } = await import('../../lib/import/memory.ts');
  const { adaptCandidateReply } = await import('../../lib/import/ai-candidates.ts');
  const { reply } = await import('./real-fixture.mjs');
  const target = { type: 'trip', id: 'synthetic-trip' }, actor = { id: 'synthetic-owner' };
  const repo = new InMemoryImportRepository();
  const auth = new MockImportAuthorizer(actor.id, target);
  let seq = 0;
  const service = new ImportService(repo, auth, { now: () => '2026-12-28T00:00:00Z' }, { next: () => `synthetic-batch-${++seq}` });
  for (let batch = 0; batch < 5; batch++) {
    const req = adaptCandidateReply(conditionReply(batch), target.id, { requestId: `synthetic-condition-${batch}`, pastedOn: '2026-12-28' });
    const { preview } = await service.previewWithHistory(actor, JSON.stringify(req));
    assert.deepEqual(preview.items.map(i => i.classification), ['REQUIRES_CONFIRMATION', 'REQUIRES_CONFIRMATION', 'REQUIRES_CONFIRMATION']);
    assert.equal(preview.confirmableRefs.length, 3);
    const receipt = await service.apply(actor, preview, preview.confirmableRefs, preview.hash);
    assert.equal(receipt.createdIds.length, 3); assert.equal(repo.rows.size, (batch + 1) * 3);
  }
  const req = adaptCandidateReply(reply(), target.id, { requestId: 'synthetic-browser', pastedOn: '2026-12-28' });
  const { preview } = await service.previewWithHistory(actor, JSON.stringify(req));
  assert.equal(preview.items.length, 11); assert.equal(preview.confirmableRefs.length, 11);
  assert.ok(preview.items.every(i => i.classification === 'REQUIRES_CONFIRMATION'));
});


test('precondition child rejects invalid stdin before p access and never echoes transient session input', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const input = { trip: id, actor: { member: id, session: { access_token: 'eyJsynthetic.signature' } }, batch: 5 };
  for (const value of [input, { ...input, trip: 'invalid', batch: 0 }, { ...input, actor: {}, batch: 0 }]) {
    const r = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/import/p4b-condition-service.mjs'], {
      input: JSON.stringify(value), encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME },
    });
    assert.ifError(r.error); assert.equal(r.status, 1);
    assert.equal(r.stdout, ''); assert.equal(r.stderr.trim(), 'LOCAL_FAILED');
    assert.doesNotMatch(r.stdout + r.stderr, /eyJsynthetic|signature|11111111/);
  }
});


test('B browser IDs cannot enter the independent direct benchmark without browser guards', async () => {
  const { benchRound } = await import('./bench-real-p4a2.mjs');
  for (const round of p4bRounds()) await assert.rejects(benchRound({ ...round, mode: diagnosticMode }, '/tmp/unused-p4b-direct'), /LOCAL_PERF_BROWSER_ROUND_REQUIRED/);
});
