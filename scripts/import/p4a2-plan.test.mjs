import test from 'node:test';
import assert from 'node:assert/strict';
import { roundPlan, getRound, assertRoundTarget, assertProductionBackend, newAttempt, csv, finishStage, summarizeAttempts } from './p4a2-plan.mjs';
import { driverArgs, productionCapability } from './p4a2-run.mjs';
import { assertDiagnosticRound } from './p4a2-diagnostic.mjs';
import { sessionCookies, actionReceipt } from './browser-perf-auth.mjs';
test('fixed plan preserves all six rounds, six attempts and alternating sequential 200 devices', () => {
 const plan = roundPlan(); assert.deepEqual(plan.map(r => r.id), ['5-r1', '15-r1', '50-r1', '200-r1', '200-r2', '200-r3']);
 assert.ok(plan.every(r => r.attempts === 6)); assert.deepEqual(plan[3].devices, plan[5].devices); assert.deepEqual(plan[4].devices, [...plan[3].devices].reverse());
 for (const id of ['', '200', '200-r4', '../200-r1']) assert.throws(() => getRound(id));
 const env = { LOCAL_LAYER: 'p', LOCAL_APP_URL: 'http://127.0.0.1:3200', PERF_MODE: 'production' };
 assert.doesNotThrow(() => assertRoundTarget(env));
 for (const bad of [{ LOCAL_LAYER: 'c' }, { LOCAL_APP_URL: 'http://127.0.0.1:3000' }, { LOCAL_APP_URL: 'http://localhost:3200' }, { PERF_MODE: 'development' }]) assert.throws(() => assertRoundTarget({ ...env, ...bad }));
 assert.equal(driverArgs(['--round', '5-r1', '--out', '/tmp/synthetic']).round.size, 5);
 for (const args of [[], ['--round', '5-r1'], ['--round', '5-r1', '--out', '/tmp/synthetic', '--round', '200-r1'], ['--profile', 'yes']]) assert.throws(() => driverArgs(args));
});
test('only the two named resend rounds bypass the diagnostic 200-only matrix', () => {
 const mode = 'development-diagnostic';
 const regular = roundPlan(mode);
 assert.deepEqual(regular.map(r => [r.id, r.size, r.attempts]), [['200-r1', 200, 6], ['200-r2', 200, 6], ['200-r3', 200, 6]]);
 for (const size of [50, 200]) {
  const id = `${size}-resend`, expected = { id, size, attempts: 6, devices: ['desktop-chromium'] };
  assert.deepEqual(getRound(id, mode), expected);
  const parsed = driverArgs(['--mode', 'dev-diagnostic', '--round', id, '--out', '/tmp/synthetic']);
  assert.deepEqual(parsed.round, { ...expected, mode });
  assert.doesNotThrow(() => assertDiagnosticRound(parsed.round));
  for (const bad of [{ size: size + 1 }, { attempts: 5 }, { devices: ['mobile-pixel'] }, { mode: 'production' }]) {
   assert.throws(() => assertDiagnosticRound({ ...parsed.round, ...bad }), /LOCAL_PERF_DIAGNOSTIC_TARGET/);
  }
  const rows = Array.from({ length: parsed.round.attempts }, (_, run) => newAttempt(parsed.round, 'desktop-chromium', run));
  assert.deepEqual(rows.map(row => row.warm), [false, true, true, true, true, true]);
  assert.ok(rows.every(row => row.size === size && row.mode === mode));
  assert.throws(() => getRound(id), /LOCAL_PERF_ROUND/);
  assert.throws(() => driverArgs(['--round', id, '--out', '/tmp/synthetic']), /LOCAL_PERF_ROUND/);
 }
 for (const id of ['5-resend', '15-resend', '51-resend', '050-resend', '50-resend-r1', '50-resend/extra', '50-r1', '15-r1', '5-r1']) {
  assert.throws(() => getRound(id, mode), /LOCAL_PERF_ROUND/);
  assert.throws(() => assertDiagnosticRound({ id, size: 50, attempts: 6, devices: ['desktop-chromium'], mode }), /LOCAL_PERF_ROUND/);
  assert.throws(() => driverArgs(['--mode', 'dev-diagnostic', '--round', id]), /LOCAL_PERF_ROUND/);
 }
 assert.deepEqual(roundPlan(mode), regular);
 for (const round of regular) assert.doesNotThrow(() => assertDiagnosticRound({ ...round, mode }));
 assert.deepEqual(roundPlan().map(r => r.id), ['5-r1', '15-r1', '50-r1', '200-r1', '200-r2', '200-r3']);
});
test('upstream timeout leaves confirm and resend not_reached; nested HTTP never creates extra attempts', () => {
 const r = getRound('200-r2'), rows = Array.from({ length: 6 }, (_, n) => newAttempt(r, 'mobile-pixel', n));
 finishStage(rows[1], 'confirm_preview', [{ step: 'confirm_preview_click_to_visible', outcome: 'timeout', real_pg_ms: null, error_code: '57014', error_message: 'synthetic' }]);
 assert.equal(rows[1].confirm_outcome, 'not_reached'); assert.equal(rows[1].write_diff, null);
 const summary = summarizeAttempts(rows), confirm = summary.find(r => r.stage === 'confirm' && r.warm);
 assert.equal(confirm.not_reached, 5); assert.equal(confirm.success, 0); assert.equal(confirm.other, 0); assert.equal(confirm.median_ms, null);
 const prep = summary.find(r => r.stage === 'confirm_preview' && r.warm); assert.equal(prep.timeout, 1); assert.equal(prep.not_reached, 4);
 for (const [n, ms] of [[2, 10], [3, 20]]) finishStage(rows[n], 'preview', [{ step: 'preview_click_to_visible', outcome: 'success', real_pg_ms: ms }, { step: 'preview_server_action_http', real_pg_ms: ms - 1 }]);
 const preview = summarizeAttempts(rows).find(r => r.stage === 'preview' && r.warm);
 assert.equal(preview.success, 2); assert.equal(preview.median_ms, 15); assert.equal(preview.max_ms, 20); assert.equal(rows.length, 6);
 assert.equal(csv([{a:1},{a:2,later:'preserved'}]).split('\n')[0], 'a,later');
 assert.match(csv([{ a: 'one,"two"\nthree', b: null }]), /"one,""two""\nthree",""/);
});
test('SSR session cookie chunks roundtrip UTF8 without storing credentials in evidence', () => {
 const session = { access_token: 'synthetic', refresh_token: 'synthetic-refresh', user: { id: 'synthetic-user', name: '合成'.repeat(2000) }, expires_at: 2110000000 };
 const cookies = sessionCookies(session); assert.ok(cookies.length > 1); assert.equal(cookies[0].name, 'sb-127-auth-token.0');
 assert.ok(cookies.every(c => c.value.length <= 3180 && c.domain === '127.0.0.1' && c.path === '/' && c.sameSite === 'Lax'));
 const data = cookies.map(c => c.value).join('').slice('base64-'.length);
 assert.deepEqual(JSON.parse(Buffer.from(data, 'base64url').toString('utf8')), session);
 assert.throws(() => sessionCookies(session, 'http://127.0.0.1:3000')); assert.throws(() => sessionCookies({}));
});
test('current production app is a hard blocker: real session cannot turn on local import', async () => {
 assert.equal(await productionCapability(), false);
 assert.throws(() => assertProductionBackend(false), /PRODUCTION_IMPORT_USES_MOCK/);
 assert.doesNotThrow(() => assertProductionBackend(true));
});

test('HTTP and direct RPC summaries keep separate spans and preserve not_reached', () => {
 const r = getRound('5-r1'), row = newAttempt(r, 'desktop-chromium', 1);
 finishStage(row, 'preview', [{step:'preview_click_to_visible',outcome:'success',real_pg_ms:30}, {step:'preview_server_action_http',outcome:'success',real_pg_ms:20}]);
 const group = summarizeAttempts([row]).filter(r => r.stage === 'preview' && r.warm);
 assert.deepEqual(group.map(r => [r.metric,r.median_ms]), [['click_to_visible',30],['server_action_http',20]]);
 const direct = {...newAttempt(r,'direct',1,'real PostgreSQL 17 + PostgREST'),direct_read_outcome:'success',direct_read_ms:10,preview_prepare_outcome:'not_reached',preview_prepare_ms:null,apply_outcome:'not_reached',apply_ms:null};
 const summaries = summarizeAttempts([direct]);
 assert.equal(summaries.find(r=>r.stage==='direct_read'&&r.warm).median_ms,10);
 assert.equal(summaries.find(r=>r.stage==='apply'&&r.warm).not_reached,1);
});

test('HTTP 200 without a successful receipt cannot count as an accepted replay', () => {
 const receipt={batchId:'synthetic-batch',actorId:'synthetic-member',target:{type:'trip',id:'synthetic-trip'},requestId:'synthetic-request',digest:'synthetic',at:'2026-12-28T00:00:00Z',counts:{NEW:3},createdIds:['synthetic-1','synthetic-2','synthetic-3'],updatedIds:[],pending:[],warnings:[],committed:{},appliedHashes:['synthetic-hash']};
 assert.deepEqual(actionReceipt('0:{"a":"$@1"}\n1:'+JSON.stringify({ok:true,data:receipt})+'\n'),receipt);
 for(const text of ['1:{"ok":false,"error":"synthetic denied"}', '1:{"ok":true,"data":{}}', '<html>synthetic error</html>']) assert.throws(()=>actionReceipt(text),/ACTION_RECEIPT_NOT_FOUND/);
});
