import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { driverArgs } from './p4a2-run.mjs';
import { roundPlan, getRound, diagnosticMode, newAttempt, summarizeAttempts, assertRoundTarget } from './p4a2-plan.mjs';
import { evidenceText, stageEvidence, overlappingSamples, snapshotDiff, resourceEvidence } from './p4a2-evidence.mjs';
import { activitySQL, activityFunctionPattern } from '../local/perf-sampler.mjs';
import { assertDevMarker, devCommand } from '../local/perf-dev-log.mjs';
import { root } from '../local/common.mjs';
import { analyze } from './p4a2-analyze.mjs';
test('diagnostic CLI has exactly three 200 rounds; every attempt and summary labels development', () => {
  const plan = roundPlan(diagnosticMode);
  assert.deepEqual(plan.map(r => [r.id,r.size,r.attempts]), [['200-r1',200,6],['200-r2',200,6],['200-r3',200,6]]);
  assert.deepEqual(plan.map(r => r.devices[0]), ['desktop-chromium','mobile-pixel','desktop-chromium']);
  const o = driverArgs(['--mode','dev-diagnostic','--round','200-r2']);
  assert.equal(o.mode, diagnosticMode); assert.match(o.output, /run-20261227-2130\/perf-dev$/);
  for (const args of [['--mode','production','--round','200-r1'], ['--mode','dev-diagnostic','--round','50-r1']]) assert.throws(() => driverArgs(args));
  const rows = Array.from({length:6},(_,n) => newAttempt(o.round, 'mobile-pixel', n));
  assert.ok(rows.every(r => r.mode === diagnosticMode && r.confirm_outcome === 'not_reached'));
  assert.ok(summarizeAttempts(rows).every(s => s.mode === diagnosticMode && s.success === 0 && s.not_reached > 0));
  const env = {PERF_MODE:diagnosticMode,LOCAL_LAYER:'p',LOCAL_APP_URL:'http://127.0.0.1:3200'};
  assert.doesNotThrow(() => assertRoundTarget(env));
  for (const bad of [{LOCAL_LAYER:'c'},{LOCAL_LAYER:'b'},{LOCAL_APP_URL:'http://127.0.0.1:3000'}]) assert.throws(() => assertRoundTarget({...env,...bad}));
});
test('full alert survives a long Playwright call log separately, UTF8 stays within 2 KB and secrets redact', () => {
  const alert = '操作未完成，請檢查內容後重試。輸入已保留。 技術資料 57014 canceling statement due to statement timeout';
  assert.equal(evidenceText(alert).text, alert);
  const long = evidenceText('合成'.repeat(2000));
  assert.equal(long.truncated, true); assert.ok(long.bytes <= 2048); assert.ok(!long.text.includes('\ufffd'));
  const secret = evidenceText('eyJsynthetic.signature token=synthetic-secret postgresql://postgres:synthetic-pass@127.0.0.1');
  assert.ok(!secret.text.includes('synthetic-secret') && !secret.text.includes('synthetic-pass') && !secret.text.includes('eyJ'));
});
test('activity query exports query start/waits/state/function names without raw query text or profiling', () => {
  for (const field of ['query_start','wait_event','state','regexp_matches','pg_stat_activity','supabase_admin']) assert.ok(activitySQL.includes(field));
  assert.ok(!/pg_stat_user_functions|alter system|alter database|row_security/i.test(activitySQL));
  assert.match(activitySQL, /app_import_\[a-z_\]\+/);
  const pattern = new RegExp(activityFunctionPattern.replace('[[:space:]]', '\\s'), 'g');
  const text = 'select * from "public"."app_import_prepare"("p_trip" := $1); select app_import_read($2)';
  assert.deepEqual([...text.matchAll(pattern)].map(m => m[1]), ['app_import_prepare','app_import_read']);
});
test('interval joins retain failures and unknown attribution without inventing a nested DB function', () => {
  const row = {...newAttempt({...getRound('200-r1'),mode:diagnosticMode},'desktop-chromium',0),preview_started_at:'2026-12-27T00:00:01Z',preview_ended_at:'2026-12-27T00:00:09Z',preview_outcome:'timeout'};
  const samples = [{at:'2026-12-27T00:00:00.900Z',elapsed_ms:200,activity:[{functions:['app_import_prepare'],wait_event:'IO'}]},
    {at:'2026-12-27T00:00:10Z',elapsed_ms:1}, {at:'2026-12-27T00:00:09.100Z',interval_started_at:'2026-12-27T00:00:08Z',disk_delta:{synthetic:{read_bytes:512}}}];
  assert.equal(overlappingSamples(row,'preview',samples).length,2);
  const evidence = stageEvidence(row,'preview',samples);
  assert.deepEqual(evidence.observed_functions,['app_import_prepare']); assert.equal(evidence.attribution,'unknown'); assert.equal(evidence.nested_function,'unknown');
  assert.deepEqual(stageEvidence(row,'confirm',samples).samples,[]);
  assert.deepEqual(snapshotDiff({candidates:[{id:1}],trip:{version:1}}, {candidates:[{id:1},{id:2}],trip:{version:1}}),
    {candidates:{unchanged:false,before_count:1,after_count:2},trip:{unchanged:true,before_count:null,after_count:null}});
});
test('dev launcher proof rejects another worktree, command, SHA, mode or output', () => {
  const marker = {mode:diagnosticMode,root,output:'/tmp/synthetic',sha:'synthetic',pid:process.pid,command:devCommand};
  assert.doesNotThrow(() => assertDevMarker(marker,'/tmp/synthetic','synthetic'));
  for (const bad of [{mode:'production'},{root:'/tmp/other'},{output:'/tmp/other'},{sha:'other'},{command:['next','start']}]) assert.throws(() => assertDevMarker({...marker,...bad},'/tmp/synthetic','synthetic'));
});
test('analysis keeps all planned rounds and joins synthetic network, DB and resource evidence', () => {
  const directory = mkdtempSync(join(tmpdir(),'p4a2-diagnostic-'));
  try {
    const r = {...getRound('200-r1'),mode:diagnosticMode}, row = newAttempt(r,'desktop-chromium',0);
    Object.assign(row,{preview_outcome:'success',preview_ms:6001,preview_started_at:'2026-12-27T00:00:01Z',preview_ended_at:'2026-12-27T00:00:08Z'});
    const device = join(directory,r.id,row.device); mkdirSync(device,{recursive:true});
    writeFileSync(join(device,`browser-${row.device}.attempts.json`),JSON.stringify([row]));
    writeFileSync(join(device,`browser-${row.device}.evidence.jsonl`),JSON.stringify({run:0,stage:'preview',kind:'server_action_post',status:200,response_bytes:123})+'\n');
    writeFileSync(join(directory,r.id,'activity.jsonl'),JSON.stringify({at:'2026-12-27T00:00:02Z',activity:[{functions:['app_import_read']}]})+'\n');
    const result = analyze(directory);
    assert.equal(result.mode,diagnosticMode); assert.equal(result.missing.length,5);
    assert.equal(result.summaries.find(s => s.stage === 'preview' && !s.warm).max_ms,6001);
    assert.equal(result.slow_or_failed[0].network[0].response_bytes,123);
    assert.deepEqual(result.slow_or_failed[0].observed_functions,['app_import_read']);
  } finally { rmSync(directory,{recursive:true,force:true}); }
});

test('resource analysis exposes p CPU/memory/IO and DB waits while unavailable stays null', () => {
  const row = {at:'synthetic',containers:{outcome:'success',text:JSON.stringify({Name:'supabase_db_trip-record-local-p',CPUPerc:'12%',MemUsage:'1MiB / 2MiB',MemPerc:'50%',BlockIO:'512B / 0B'})},database:{outcome:'success',text:'{"locks":[{"granted":false}],"activity":[{"wait_event":"IO"}]}'} };
  const result = resourceEvidence(row);
  assert.equal(result.containers[0].cpu_percent,'12%'); assert.equal(result.containers[0].block_io,'512B / 0B');
  assert.equal(result.database.activity[0].wait_event,'IO');
  assert.equal(resourceEvidence({...row,containers:{outcome:'unavailable'}}).containers,null);
});

test('dedicated resend round keeps six desktop attempts without changing the diagnostic matrix', () => {
  const o = driverArgs(['--mode', 'dev-diagnostic', '--round', '200-resend', '--out', '/tmp/synthetic']);
  assert.deepEqual(o.round.devices, ['desktop-chromium']); assert.equal(o.round.attempts, 6); assert.equal(o.round.size, 200);
  assert.equal(roundPlan(diagnosticMode).length, 3);
  assert.throws(() => getRound('200-resend', 'production'));
});

test('assertion evidence keeps multiline diffs up to 8 KiB and redacts quoted credentials', async () => {
  const { assertionEvidence } = await import('./p4a2-evidence.mjs');
  const diff = '- Expected - 83\n+ Received + 83\n' + '合成 pending\n'.repeat(90);
  assert.equal(assertionEvidence(new Error(diff)).text, diff);
  const capped = assertionEvidence(new Error(diff.repeat(20)));
  assert.ok(capped.truncated); assert.ok(capped.bytes <= 8192); assert.ok(!capped.text.includes('\ufffd'));
  const safe = assertionEvidence(new Error('"access_token": "synthetic-access"\n"refresh_token":"synthetic-refresh"\nauthorization=Bearer synthetic-bearer\neyJsynthetic.signature\npostgresql://postgres:synthetic-pass@127.0.0.1'));
  for (const secret of ['synthetic-access', 'synthetic-refresh', 'synthetic-bearer', 'eyJsynthetic', 'synthetic-pass']) assert.ok(!safe.text.includes(secret));
});

test('receipt failure always checks DB equality and records both independent failures before throwing', async () => {
  const { verifyReplay } = await import('./p4a2-evidence.mjs');
  for (const dbFails of [false, true]) {
    const events = [], receiptError = new Error('synthetic receipt parse failed');
    let checked = false;
    await assert.rejects(verifyReplay(() => { throw receiptError; }, () => {
      checked = true;
      if (dbFails) assert.deepEqual({ candidates: [1, 2, 3, 4] }, { candidates: [1, 2, 3] });
    }, event => events.push(event)), error => error === receiptError);
    assert.ok(checked);
    assert.deepEqual(events.map(e => [e.check, e.outcome]), [['receipt', 'failure'], ['database', dbFails ? 'failure' : 'success']]);
    assert.equal(events[0].error.text, receiptError.message);
    if (dbFails) assert.match(events[1].error.text, /candidates/);
  }
  const events = [];
  await verifyReplay(() => {}, () => {}, event => events.push(event));
  assert.deepEqual(events.map(e => e.outcome), ['success', 'success']);
});

test('receipt evidence keeps full fingerprints and minimal paths without original text or IDs', async () => {
  const { receiptEvidence } = await import('./p4a2-evidence.mjs');
  const first = { digest: 'synthetic', pending: [{ item: { payload: { name_zh: '首爾 서울 🧳' } } }], createdIds: ['synthetic-id'] };
  const changed = { ...first, pending: [{ item: { payload: { name_zh: 'different private text' } } }] };
  const a = receiptEvidence('first', first), b = receiptEvidence('replay', changed, first);
  assert.notEqual(a.sha256, b.sha256);
  assert.equal(b.equal, false);
  assert.deepEqual(b.differences.map(d => d.path), ['/pending/0/item/payload/name_zh']);
  assert.ok(!JSON.stringify(b).includes('private text'));
  assert.ok(!JSON.stringify(b).includes('synthetic-id'));
  assert.equal(receiptEvidence('history', { createdIds: first.createdIds, pending: first.pending, digest: first.digest }, first).equal, true);
  for (const delta of [{ digest: 'other' }, { createdIds: ['other'] }, { pending: [] }]) {
    assert.equal(receiptEvidence('replay', { ...first, ...delta }, first).equal, false);
  }
});

test('full equality rejects original-text differences and history still runs after replay and DB failure', async () => {
  const { assertReceiptEqual, verifyReplay } = await import('./p4a2-evidence.mjs');
  const first = { pending: [{ original: '首爾 서울 🧳' }], digest: 'same', createdIds: ['synthetic'] };
  assert.doesNotThrow(() => assertReceiptEqual(structuredClone(first), first));
  for (const change of [{ pending: [] }, { digest: 'other' }, { createdIds: ['other'] }, { pending: [{ original: 'é¦–çˆ¾' }] }]) {
    assert.throws(() => assertReceiptEqual({ ...first, ...change }, first), error => {
      assert.match(error.message, /RECEIPT_MISMATCH/);
      assert.ok(!error.message.includes('首爾') && !error.message.includes('é¦–'));
      return true;
    });
  }
  const recorded = [];
  await assert.rejects(verifyReplay(() => { throw new Error('receipt failed'); }, () => { throw new Error('DB failed'); },
    result => recorded.push(result), () => { throw new Error('history failed'); }), /receipt failed/);
  assert.deepEqual(recorded.map(r => [r.check, r.outcome]), [['receipt', 'failure'], ['database', 'failure'], ['history', 'failure']]);
});
