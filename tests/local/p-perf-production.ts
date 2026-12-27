import { test, expect, type Page, type Request } from '@playwright/test';
import type { Session } from '@supabase/supabase-js';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { candidateFixture as rawCandidateFixture, clearPreviews, dataSnapshot, reply } from '../../scripts/import/real-fixture.mjs';
import type { LocalFixture } from './support';
const candidateFixture = (s: Parameters<typeof rawCandidateFixture>[0], size: number) => rawCandidateFixture(s, size) as unknown as Promise<LocalFixture>;
import { perfTarget } from '../../scripts/local/perf-sql.mjs';
import { failureFields } from '../../scripts/local/perf-results.mjs';
import { csv, finishStage, getRound, newAttempt, summarizeAttempts, assertRoundTarget } from '../../scripts/import/p4a2-plan.mjs';
import { sessionCookies, actionReceipt } from '../../scripts/import/browser-perf-auth.mjs';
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
 const round = getRound(process.env.PERF_ROUND), device = process.env.LOCAL_PERF_DEVICE!;
 if (!round.devices.includes(device)) throw new Error('LOCAL_PERF_DEVICE');
 const directory = process.env.PERF_OUTPUT!;
 if (!directory) throw new Error('LOCAL_PERF_OUTPUT');
 const rows = Array.from({ length: 6 }, (_, run) => newAttempt(round, device, run));
 const save = () => {
  writeFileSync(join(directory, `browser-${device}.csv`), csv(rows), { mode: 0o600 });
  writeFileSync(join(directory, `browser-${device}.attempts.json`), JSON.stringify(rows) + '\n', { mode: 0o600 });
  writeFileSync(join(directory, `browser-${device}.summary.csv`), csv(summarizeAttempts(rows)), { mode: 0o600 });
 };
 save();
 test(`production p ${round.id} ${device}: first + five warm`, async ({ page }) => {
  test.setTimeout(720_000);
  const s = perfTarget();
  const violations: string[] = [];
  // Strict p boundary, including other loopback services. Do not log URLs/bodies.
  await page.context().route('**/*', async route => {
   const u = new URL(route.request().url());
   if (['data:', 'blob:', 'about:'].includes(u.protocol) || ['http://127.0.0.1:3200', 'http://127.0.0.1:55621'].includes(u.origin)) await route.continue();
   else { violations.push('FOREIGN_NETWORK_TARGET'); await route.abort(); }
  });
  let current: ReturnType<typeof newAttempt> | undefined;
  const pending = new Set<Promise<void>>();
  const owners = new Map<Request, ReturnType<typeof newAttempt>>();
  const onRequest = (req: Request) => {
   if (!current) return;
   owners.set(req, current);
   if (new URL(req.url()).pathname.startsWith('/rest/v1/rpc/')) current.browser_rpc_count++;
   if (req.headers()['next-action']) current.action_count++;
  };
  page.on('request', onRequest);
  page.on('requestfinished', req => {
   const row = owners.get(req); owners.delete(req);
   if (!row) return;
   const task = req.sizes().then(size => {
    row.browser_response_bytes += size.responseBodySize;
    if (new URL(req.url()).pathname.startsWith('/rest/v1/rpc/')) row.browser_rpc_response_bytes += size.responseBodySize;
   }).catch(() => { row.network_size_unavailable = true; });
   pending.add(task); void task.finally(() => pending.delete(task));
  });
  const read = await candidateFixture(s, round.size).catch(error => {
   const f = failureFields(error); rows[0].setup_outcome = 'failure'; rows[0].setup_error_code = f.error_code; rows[0].setup_error_message = f.error_message; save(); throw error;
  }), baseline = dataSnapshot(s, read.trip);
  try {
   for (const row of rows) {
    current = row; row.started_at = new Date().toISOString();
    let write: Awaited<ReturnType<typeof candidateFixture>> | undefined;
    try {
     await signIn(page, read.owner);
     row.setup_outcome = 'success';
     const measure = async (stage: string, trip: string, action: () => Promise<void>, validate: () => void | Promise<void>, prefix: unknown[] = [reply(), false]) => {
      const timings: Timing[] = [];
      const requests: Request[] = [];
      const observe = (req: Request) => { if (matchesAction(req, trip, prefix)) requests.push(req); };
      page.on('request', observe);
      row[`${stage}_started_at`] = new Date().toISOString();
      try {
       return await measureAction(page, { size: round.size, sample: 'A08-11', run: row.run, warm: row.warm }, stage,
        action, timings, () => {}, validate, req => matchesAction(req, trip, prefix), { kind: stage === 'confirm' ? 'receipt' : 'preview', count: stage === 'confirm' ? 3 : 11 });
      } finally {
       page.off('request', observe);
       finishStage(row, stage, timings);
       row[`${stage}_action_request_count`] = requests.length;
       row[`${stage}_http_observed_ms`] = requests.length === 1 && requests[0].timing().responseEnd >= 0 ? requests[0].timing().responseEnd : null;
       row[`${stage}_ended_at`] = new Date().toISOString();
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
     await open(read.trip);
     await measure('preview', read.trip, preview, () => expect(dataSnapshot(s, read.trip)).toEqual(baseline));
     clearPreviews(s, read.trip, read.owner);
     write = await candidateFixture(s, round.size);
     const copy = write, before = dataSnapshot(s, copy.trip);
     await signIn(page, copy.owner); await open(copy.trip);
     const prepared = await measure('confirm_preview', copy.trip, preview, async () => {
      expect(dataSnapshot(s, copy.trip)).toEqual(before);
      await expect(page.locator('.import-item input:checked')).toHaveCount(0);
      for (let n = 1; n <= 3; n++) await page.getByLabel(`選取 candidate-${n}`, { exact: true }).check();
      await expect(page.locator('.import-item input:checked')).toHaveCount(3);
      await page.getByRole('button', { name: '確認所選項目', exact: true }).click();
     });
     if (!prepared) continue;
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
       expect(added).toHaveLength(3); expect(after.candidates).toHaveLength(round.size + 3);
       expect(after.candidates.filter((c: { id: string }) => previous.has(c.id))).toEqual(before.candidates);
       for (const key of ['votes', 'memos', 'plans', 'itinerary']) expect(after[key]).toEqual(before[key]);
      }, [['candidate-1', 'candidate-2', 'candidate-3']]);
     } finally { page.off('request', capture); }
     if (!confirmed) continue;
     row.resend_outcome = 'failure';
     try {
      expect(original, 'Original apply request is required for a real resend').toBeDefined();
      const applied = dataSnapshot(s, copy.trip), headers = original!.headers();
      const start = performance.now();
      const response = await page.request.post(original!.url(), { data: original!.postData()!, headers: Object.fromEntries(
       ['content-type', 'next-action', 'next-router-state-tree', 'origin', 'accept'].filter(key => headers[key]).map(key => [key, headers[key]])) });
      const replayBody = await response.text(), elapsed = performance.now() - start;
      expect(response.ok()).toBe(true);
      const originalResponse = await original!.response();
      expect(originalResponse).not.toBeNull();
      const initialReceipt = actionReceipt(await originalResponse!.text()), replayReceipt = actionReceipt(replayBody);
      expect(initialReceipt.createdIds).toHaveLength(3); expect(replayReceipt).toEqual(initialReceipt);
      row.resend_response_bytes = Buffer.byteLength(replayBody);
      await response.dispose();
      const replayed = dataSnapshot(s, copy.trip);
      row.replay_diff = replayed.candidates.length - applied.candidates.length;
      expect(replayed).toEqual(applied); expect(row.replay_diff).toBe(0);
      await page.reload(); await page.getByRole('button', { name: '查看收據', exact: true }).click();
      await expect(page.locator('.import-receipt')).toContainText('新增 3 筆');
      expect(dataSnapshot(s, copy.trip)).toEqual(applied);
      row.resend_outcome = 'success'; row.resend_ms = elapsed;
     } catch (error) {
      const f = failureFields(error); row.resend_outcome = f.outcome; row.resend_error_code = f.error_code; row.resend_error_message = f.error_message;
     }
    } catch (error) {
     const f = failureFields(error); row.setup_outcome = 'failure'; row.setup_error_code = f.error_code; row.setup_error_message = f.error_message;
    } finally {
     try {
      if (write) await write.cleanup();
      clearPreviews(s, read.trip, read.owner); row.cleanup_outcome = 'success';
     } catch (error) {
      const f = failureFields(error); row.cleanup_outcome = 'failure'; row.cleanup_error_code = f.error_code; row.cleanup_error_message = f.error_message; throw error;
     } finally { await Promise.all(pending); row.ended_at = new Date().toISOString(); current = undefined; save(); }
    }
   }
  } finally { await read.cleanup(); save(); }
  expect(violations).toEqual([]);
  expect(rows.filter(row => row.setup_outcome !== 'success' || ['preview', 'confirm_preview', 'confirm', 'resend'].some(stage => row[`${stage}_outcome`] !== 'success'))).toEqual([]);
 });
}
