import { test, expect, type Page, type Request } from '@playwright/test';
import type { Session } from '@supabase/supabase-js';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { candidateFixture as rawCandidateFixture, clearPreviews, dataSnapshot, reply } from '../../scripts/import/real-fixture.mjs';
import type { LocalFixture } from './support';
const candidateFixture = (s: Parameters<typeof rawCandidateFixture>[0], size: number) => rawCandidateFixture(s, size) as unknown as Promise<LocalFixture>;
import { sql } from '../../scripts/local/common.mjs';
import { conditionTrip, dataVolume } from '../../scripts/import/p4b-browser-fixture.mjs';
import { perfTarget } from '../../scripts/local/perf-sql.mjs';
import { evidenceText, snapshotDiff, assertionEvidence, verifyReplay, receiptEvidence, assertReceiptEqual } from '../../scripts/import/p4a2-evidence.mjs';
import { boundedWriter } from '../../scripts/local/perf-sampler.mjs';
import { failureFields } from '../../scripts/local/perf-results.mjs';
import { csv, finishStage, getRound, newAttempt, summarizeAttempts, assertRoundTarget, assertRoundDigest, requiredStages } from '../../scripts/import/p4a2-plan.mjs';
import { sessionCookies, actionReceipt, historyReceipt, flightResponseText, forwardFlight } from '../../scripts/import/browser-perf-auth.mjs';
import { measureAction, matchesAction, type Timing } from './perf-measurement';

// The current browser client uses supabase-js localStorage. Also install the
// standard SSR base64/chunked cookies without introducing a production login UI.
async function signIn(page: Page, actor: { freshSession: () => Promise<Session> }) {
 const session = await actor.freshSession(); // Real p GoTrue password grant.
 await page.context().clearCookies();
 await page.context().addCookies(sessionCookies(session));
 await page.goto('/login');
 await page.evaluate(session => {
  localStorage.clear(); sessionStorage.clear();
  localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
 }, session);
}
export function defineProductionTests() {
 assertRoundTarget(process.env);
 const mode = process.env.PERF_MODE!;
 const round = getRound(process.env.PERF_ROUND, mode), device = process.env.LOCAL_PERF_DEVICE!;
 if (!round.devices.includes(device)) throw new Error('LOCAL_PERF_DEVICE');
 const flow = round.scenario === 'flow', priorImports = round.priorImports ?? 0;
 const directory = process.env.PERF_OUTPUT!;
 if (!directory) throw new Error('LOCAL_PERF_OUTPUT');
 const rows = Array.from({ length: 6 }, (_, run) => newAttempt({ ...round, mode }, device, run));
 const save = () => {
  writeFileSync(join(directory, `browser-${device}.csv`), csv(rows), { mode: 0o600 });
  writeFileSync(join(directory, `browser-${device}.attempts.json`), JSON.stringify(rows) + '\n', { mode: 0o600 });
  writeFileSync(join(directory, `browser-${device}.summary.csv`), csv(summarizeAttempts(rows)), { mode: 0o600 });
 };
 test(`${mode} p ${round.id} ${device}: first + five warm`, async ({ page }) => {
  save();
  const diagnostics = boundedWriter(join(directory, `browser-${device}.evidence.jsonl`));
  test.setTimeout(720_000);
  const s = perfTarget() as Record<string, string>;
  const checkDigest = () => assertRoundDigest({ ...round, mode }, sql(s.DB_URL, "select md5(prosrc) from pg_proc where oid='app_import_read(uuid)'::regprocedure;", { readonly: true }).trim());
  checkDigest();
  const violations: string[] = [];
  // Strict p boundary, including other loopback services. Do not log URLs/bodies.
  const captured = new Map<Request, Promise<{ bytes: Buffer } | { error: true }>>();
  const capturedText = async (req: Request) => {
   const capture = captured.get(req);
   if (!capture) throw new Error('LOCAL_PERF_FLIGHT_CAPTURE_MISSING');
   const result = await capture;
   if ('error' in result) throw new Error('LOCAL_PERF_FLIGHT_CAPTURE_FAILED');
   return result.bytes.toString('utf8');
  };
  await page.context().route('**/*', async route => {
   const u = new URL(route.request().url());
   if (['data:', 'blob:', 'about:'].includes(u.protocol) || ['http://127.0.0.1:3200', 'http://127.0.0.1:55621'].includes(u.origin)) {
    const req = route.request();
    if (u.origin === 'http://127.0.0.1:3200' && req.method() === 'POST' && req.headers()['next-action']) {
     // Capture upstream API bytes before Chromium/CDP can misdecode Flight.
     // Exactly one upstream POST; do not retry or follow redirects outside p.
     const task = forwardFlight(route).then(bytes => ({ bytes }), async () => {
      await route.abort().catch(() => {}); return { error: true as const };
     });
     captured.set(req, task); await task;
    } else await route.continue();
   }
   else { violations.push('FOREIGN_NETWORK_TARGET'); await route.abort(); }
  });
  let current: ReturnType<typeof newAttempt> | undefined;
  const pending = new Set<Promise<void>>();
  let stageNow = 'setup';
  let requestNumber = 0;
  const posts = new Map<Request, { id: number; stage: string; row: ReturnType<typeof newAttempt>; at: string }>();
  const owners = new Map<Request, ReturnType<typeof newAttempt>>();
  const onRequest = (req: Request) => {
   if (!current) return;
   owners.set(req, current);
   if (new URL(req.url()).pathname.startsWith('/rest/v1/rpc/')) current.browser_rpc_count++;
   if (req.method() === 'POST' && req.headers()['next-action']) {
    current.action_count++;
    posts.set(req, { id: ++requestNumber, row: current, stage: stageNow, at: new Date().toISOString() });
   }
  };
  page.on('request', onRequest);
  page.on('requestfailed', req => {
   const post = posts.get(req); posts.delete(req); owners.delete(req);
   if (post) diagnostics({ mode, round: round.id, device, run: post.row.run, stage: post.stage, kind: 'server_action_post', id: post.id, at: post.at, ended_at: new Date().toISOString(), status: null, response_bytes: null, outcome: 'network_failure' });
  });
  page.on('requestfinished', req => {
   const row = owners.get(req); owners.delete(req);
   if (!row) return;
   const post = posts.get(req); posts.delete(req);
   const task = (async () => {
    let bytes: number | null = null;
    try {
     const size = await req.sizes(); bytes = size.responseBodySize;
     row.browser_response_bytes += size.responseBodySize;
     if (new URL(req.url()).pathname.startsWith('/rest/v1/rpc/')) row.browser_rpc_response_bytes += size.responseBodySize;
    } catch { row.network_size_unavailable = true; }
    if (post) {
     let status: number | null = null;
     try { status = (await req.response())?.status() ?? null; } catch { /* Explicit unknown status. */ }
     diagnostics({ mode, round: round.id, device, run: row.run, stage: post.stage, kind: 'server_action_post', id: post.id, at: post.at, ended_at: new Date().toISOString(), status, response_bytes: bytes, outcome: 'finished' });
    }
   })();
   pending.add(task); void task.finally(() => pending.delete(task));
  });
  let read: LocalFixture | undefined;
  try {
   if (!flow) {
    read = await candidateFixture(s, round.size);
    await conditionTrip(s, read, priorImports, (event: { batch: number; [key: string]: unknown }) => diagnostics({ mode, round: round.id, stage: 'read_precondition', ...event }));
   }
   const baseline = read ? dataSnapshot(s, read.trip) : undefined;
   for (const row of rows) {
    current = row; stageNow = 'setup'; row.started_at = new Date().toISOString();
    let write: Awaited<ReturnType<typeof candidateFixture>> | undefined;
    try {
     row.prosrc_md5_before = checkDigest();
     if (read) await signIn(page, read.owner);
     row.setup_outcome = 'success';
     const measure = async (stage: string, trip: string, action: () => Promise<void>, validate: () => void | Promise<void>, prefix: unknown[] = [reply(), false]) => {
      const beforeStage = dataSnapshot(s, trip);
      stageNow = stage;
      const timings: Timing[] = [];
      const requests: Request[] = [];
      const observe = (req: Request) => { if (matchesAction(req, trip, prefix)) requests.push(req); };
      page.on('request', observe);
      row[`${stage}_started_at`] = new Date().toISOString();
      try {
       return await measureAction(page, { size: round.size, sample: 'A08-11', run: row.run, warm: row.warm }, stage,
        action, timings, () => {}, validate, req => matchesAction(req, trip, prefix), { kind: stage === 'confirm' ? 'receipt' : 'preview', count: stage === 'confirm' ? 3 : 11 }, error => diagnostics({ mode, round: round.id, device, run: row.run, stage, kind: 'assertion_error', error: assertionEvidence(error) }));
      } finally {
       row[`${stage}_ended_at`] = new Date().toISOString();
       try {
        diagnostics({ mode, round: round.id, device, run: row.run, stage, kind: 'db_diff', at: new Date().toISOString(), diff: snapshotDiff(beforeStage, dataSnapshot(s, trip)) });
       } catch { diagnostics({ mode, round: round.id, device, run: row.run, stage, kind: 'db_diff', outcome: 'unavailable' }); }
       try {
        const alerts = await page.getByRole('alert').allTextContents();
        diagnostics({ mode, round: round.id, device, run: row.run, stage, kind: 'alerts', at: new Date().toISOString(), count: alerts.length, alerts: alerts.map(text => evidenceText(text)) });
       } catch { diagnostics({ mode, round: round.id, device, run: row.run, stage, kind: 'alerts', outcome: 'unavailable' }); }
       page.off('request', observe);
       finishStage(row, stage, timings);
       row[`${stage}_action_request_count`] = requests.length;
       row[`${stage}_http_observed_ms`] = requests.length === 1 && requests[0].timing().responseEnd >= 0 ? requests[0].timing().responseEnd : null;
       save();
      }
     };
     const open = async (trip: string) => {
      await page.goto(`/trip/${trip}/import`);
      await page.getByRole('button', { name: '從 AI 對話加入', exact: true }).click();
      await page.getByLabel('貼上 AI 回覆').fill(reply());
     };
     const preview = async () => {
      await page.getByRole('button', { name: '預覽候選', exact: true }).click();
      await expect(page.getByRole('heading', { name: '匯入預覽', exact: true })).toBeVisible();
      await expect(page.locator('.import-item')).toHaveCount(11);
      await expect(page.getByLabel('選取 candidate-1', { exact: true })).toBeEnabled();
     };
     if (read) {
      row.read_prior_imports_completed = priorImports;
      row.preview_trip = read.trip;
      expect(dataSnapshot(s, read.trip).candidates).toHaveLength(round.size + priorImports * 3);
      row.preview_volume = JSON.stringify(dataVolume(s, read.trip));
      await open(read.trip);
      await measure('preview', read.trip, preview, async () => {
       expect(dataSnapshot(s, read!.trip)).toEqual(baseline);
       await expect(page.locator('.import-item input:checked')).toHaveCount(0);
      });
      clearPreviews(s, read.trip, read.owner);
     }
     write = await candidateFixture(s, round.size);
     const copy = write;
     row.confirm_trip = copy.trip;
     row.confirm_volume = JSON.stringify(dataVolume(s, copy.trip));
     row.write_prior_imports_completed = 0;
     stageNow = 'write_precondition';
     await conditionTrip(s, copy, priorImports, (event: { batch: number; [key: string]: unknown }) => {
      row.write_prior_imports_completed = event.batch;
      row.confirm_volume = JSON.stringify(event.after);
      diagnostics({ mode, round: round.id, device, run: row.run, stage: 'write_precondition', ...event }); save();
     });
     const before = dataSnapshot(s, copy.trip);
     expect(before.candidates).toHaveLength(round.size + priorImports * 3);
     row.confirm_trip = copy.trip;
     row.confirm_volume = JSON.stringify(dataVolume(s, copy.trip));
     if (flow) { row.preview_trip = copy.trip; row.preview_volume = row.confirm_volume; }
     await signIn(page, copy.owner); await open(copy.trip);
     const prepared = await measure(flow ? 'preview' : 'confirm_preview', copy.trip, preview, async () => {
      expect(dataSnapshot(s, copy.trip)).toEqual(before);
      await expect(page.locator('.import-item input:checked')).toHaveCount(0);
      for (let n = 1; n <= 3; n++) await page.getByLabel(`選取 candidate-${n}`, { exact: true }).check();
      await expect(page.locator('.import-item input:checked')).toHaveCount(3);
      await page.getByRole('button', { name: '確認所選項目', exact: true }).click();
     });
     if (!prepared) continue;
     if (flow) {
      expect(row.preview_action_request_count).toBe(1);
      expect(row.confirm_preview_action_request_count).toBe(0);
      expect(row.preview_trip).toBe(row.confirm_trip);
     }
     let original: Request | undefined;
     const capture = (req: Request) => { if (matchesAction(req, copy.trip, [['candidate-1', 'candidate-2', 'candidate-3']])) original = req; };
     page.on('request', capture);
     let confirmed;
     try {
      confirmed = await measure('confirm', copy.trip, async () => {
       await page.getByRole('dialog').getByRole('button', { name: '套用至 本機合成資料庫', exact: true }).click();
       await expect(page.getByRole('heading', { name: '匯入收據', exact: true })).toBeVisible();
       await expect(page.locator('.import-receipt')).toContainText('新增 3 筆');
      }, () => {
       const after = dataSnapshot(s, copy.trip);
       const previous = new Set(before.candidates.map((c: { id: string }) => c.id));
       const added = after.candidates.filter((c: { id: string }) => !previous.has(c.id));
       row.write_diff = added.length;
       expect(added).toHaveLength(3); expect(after.candidates).toHaveLength(round.size + priorImports * 3 + 3);
       row.after_confirm_volume = JSON.stringify(dataVolume(s, copy.trip));
       expect(after.candidates.filter((c: { id: string }) => previous.has(c.id))).toEqual(before.candidates);
       for (const key of ['votes', 'memos', 'plans', 'itinerary']) expect(after[key]).toEqual(before[key]);
      }, [['candidate-1', 'candidate-2', 'candidate-3']]);
     } finally { page.off('request', capture); }
     if (!confirmed) continue;
     stageNow = 'resend';
     row.resend_started_at = new Date().toISOString();
     row.resend_outcome = 'failure';
     const applied = dataSnapshot(s, copy.trip);
     const receiptRecord = (source: string, receipt: unknown, expected?: unknown) => diagnostics({ mode, round: round.id, device, run: row.run, stage: 'resend', kind: 'receipt_snapshot', ...receiptEvidence(source, receipt, expected) });
     diagnostics({ mode, round: round.id, device, run: row.run, stage: 'resend', kind: 'database_snapshot', ...receiptEvidence('after_apply', applied) });
     let initialReceipt: ReturnType<typeof actionReceipt> | undefined;
     let replayReceipt: ReturnType<typeof actionReceipt> | undefined;
     try {
      let elapsed = 0;
      await verifyReplay(async () => {
       expect(original, 'Original apply request is required for a real resend').toBeDefined();
       const originalResponse = await original!.response();
       expect(originalResponse).not.toBeNull();
       const firstText = await capturedText(original!);
       diagnostics({ mode, round: round.id, device, run: row.run, stage: 'resend', kind: 'receipt_transport', source: 'first', transport: 'route-fetch-buffer',
        upstream_bytes: Buffer.byteLength(firstText), content_type: evidenceText(originalResponse!.headers()['content-type'], 100) });
       initialReceipt = actionReceipt(firstText);
       receiptRecord('first', initialReceipt);
       expect(initialReceipt.createdIds.length).toBe(3);
       const headers = original!.headers();
       const start = performance.now();
       row.resend_action_request_count = 1;
       row.action_count++;
       const response = await page.request.post(original!.url(), { data: original!.postDataBuffer()!, maxRedirects: 0, maxRetries: 0, headers: Object.fromEntries(
        ['content-type', 'next-action', 'next-router-state-tree', 'origin', 'accept'].filter(key => headers[key]).map(key => [key, headers[key]])) });
       try {
        const replayBody = await flightResponseText(response); elapsed = performance.now() - start;
        diagnostics({ mode, round: round.id, device, run: row.run, stage: 'resend', kind: 'server_action_post', id: ++requestNumber, at: row.resend_started_at, ended_at: new Date().toISOString(), status: response.status(), response_bytes: Buffer.byteLength(replayBody), outcome: 'finished' });
        row.resend_response_bytes = Buffer.byteLength(replayBody);
        expect(response.ok()).toBe(true);
        replayReceipt = actionReceipt(replayBody);
        receiptRecord('replay', replayReceipt, initialReceipt);
        assertReceiptEqual(replayReceipt.createdIds, initialReceipt.createdIds);
        assertReceiptEqual(replayReceipt, initialReceipt);
       } finally { await response.dispose(); }
      }, () => {
       const replayed = dataSnapshot(s, copy.trip);
       row.replay_diff = replayed.candidates.length - applied.candidates.length;
       diagnostics({ mode, round: round.id, device, run: row.run, stage: 'resend', kind: 'database_snapshot', ...receiptEvidence('after_replay', replayed, applied) });
       diagnostics({ mode, round: round.id, device, run: row.run, stage: 'resend', kind: 'db_diff', diff: snapshotDiff(applied, replayed) });
       assertReceiptEqual(replayed, applied); expect(row.replay_diff).toBe(0);
      }, result => {
       row[`resend_${result.check}_outcome`] = result.outcome;
       diagnostics({ mode, round: round.id, device, run: row.run, stage: 'resend', kind: 'replay_check', ...result });
      }, async () => {
       await verifyReplay(async () => {
        // Register before reload: historyMock runs on mount, not on the view click.
        const historyResponse = page.waitForResponse(res => matchesAction(res.request(), copy.trip, []) && (() => {
         try { return JSON.parse(res.request().postData() ?? '').length === 2; } catch { return false; }
        })());
        // Observe rejection immediately even if reload fails.
        void historyResponse.catch(() => {});
        await page.reload();
        const response = await historyResponse;
        expect(response.ok()).toBe(true);
        const first = initialReceipt;
        if (!first) throw new Error('LOCAL_PERF_FIRST_RECEIPT_UNAVAILABLE');
        const reloaded = historyReceipt(await capturedText(response.request()), first.batchId);
        receiptRecord('reload_history', reloaded, first);
        await page.locator('.import-history-card').filter({ hasText: first.batchId }).getByRole('button', { name: '查看收據', exact: true }).click();
        await expect(page.locator('.import-receipt')).toContainText('新增 3 筆');
        await expect(page.locator('.import-receipt')).toContainText(first.batchId);
        assertReceiptEqual(reloaded, first);
        if (!replayReceipt) throw new Error('LOCAL_PERF_REPLAY_RECEIPT_UNAVAILABLE');
        assertReceiptEqual(reloaded, replayReceipt);
       }, () => {
        const afterReload = dataSnapshot(s, copy.trip);
        diagnostics({ mode, round: round.id, device, run: row.run, stage: 'resend', kind: 'database_snapshot', ...receiptEvidence('after_reload', afterReload, applied) });
        assertReceiptEqual(afterReload, applied);
       }, result => diagnostics({ mode, round: round.id, device, run: row.run, stage: 'resend', kind: 'reload_check', ...result }));
      });
      row.resend_outcome = 'success'; row.resend_ms = elapsed;
     } catch (error) {
      if (row.resend_action_request_count === 1 && row.resend_response_bytes === undefined) diagnostics({ mode, round: round.id, device, run: row.run, stage: 'resend', kind: 'server_action_post', id: ++requestNumber, at: row.resend_started_at, ended_at: new Date().toISOString(), status: null, response_bytes: null, outcome: 'network_failure' });
      diagnostics({ mode, round: round.id, device, run: row.run, stage: 'resend', kind: 'assertion_error', error: assertionEvidence(error) });
      const f = failureFields(error); row.resend_outcome = f.outcome; row.resend_error_code = f.error_code; row.resend_error_message = f.error_message;
     } finally {
      row.resend_ended_at = new Date().toISOString();
      const alerts = await page.getByRole('alert').allTextContents();
      diagnostics({ mode, round: round.id, device, run: row.run, stage: 'resend', kind: 'alerts', at: new Date().toISOString(), count: alerts.length, alerts: alerts.map(text => evidenceText(text)) });
     }
    } catch (error) {
     const f = failureFields(error); row.setup_outcome = 'failure'; row.setup_error_code = f.error_code; row.setup_error_message = f.error_message;
    } finally {
     try {
      const alerts = await page.getByRole('alert').allTextContents();
      diagnostics({ mode, round: round.id, device, run: row.run, stage: stageNow, kind: 'attempt_final_alerts', at: new Date().toISOString(), count: alerts.length, alerts: alerts.map(text => evidenceText(text)) });
     } catch { diagnostics({ mode, round: round.id, device, run: row.run, kind: 'attempt_final_alerts', outcome: 'unavailable' }); }
     stageNow = 'cleanup';
     try {
      try { if (write) await write.cleanup(); } finally { row.prosrc_md5_after = checkDigest(); }
      if (read) clearPreviews(s, read.trip, read.owner); row.cleanup_outcome = 'success';
     } catch (error) {
      const f = failureFields(error); row.cleanup_outcome = 'failure'; row.cleanup_error_code = f.error_code; row.cleanup_error_message = f.error_message; throw error;
     } finally { await Promise.all(pending);
      for (const [req, post] of posts) if (post.row === row) {
       diagnostics({ mode, round: round.id, device, run: row.run, stage: post.stage, kind: 'server_action_post', id: post.id, at: post.at, ended_at: null, status: null, response_bytes: null, outcome: 'unfinished' }); posts.delete(req);
      }
      row.ended_at = new Date().toISOString(); current = undefined; captured.clear(); save(); }
    }
   }
  } catch (error) {
   if (!rows.some(row => row.started_at)) {
    const f = failureFields(error); rows[0].setup_outcome = 'failure'; rows[0].setup_error_code = f.error_code; rows[0].setup_error_message = f.error_message;
   }
   throw error;
  } finally {
   try { if (read) await read.cleanup(); }
   finally { try { checkDigest(); } finally { save(); } }
  }
  expect(violations).toEqual([]);
  if (flow) expect(new Set(rows.map(row => row.confirm_trip)).size).toBe(rows.length);
  else for (const row of rows) expect(row.preview_trip).not.toBe(row.confirm_trip);
  expect(rows.filter(row => row.setup_outcome !== 'success' || requiredStages(round).some(stage => row[`${stage}_outcome`] !== 'success'))).toEqual([]);
 });
}
