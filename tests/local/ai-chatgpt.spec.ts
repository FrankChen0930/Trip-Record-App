import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeFixture, signIn, shot, localStatus, preventExternalTraffic, type LocalFixture } from './support';
import { sql } from '../../scripts/local/common.mjs';
import { literal as q } from '../../scripts/local/verify-support.mjs';
import { aiSample } from '../../lib/import/ai-sample';

// Read the supplied attachment verbatim; do not serialize or repair it before paste.
const reply = readFileSync(join(process.cwd(), 'tests/fixtures/ai/chatgpt-a08.json'), 'utf8');
const input = JSON.parse(reply) as { candidates: { name: string; sources?: { title: string; url?: string; claim?: string }[] }[] };
function snapshot(f: LocalFixture) {
  return JSON.parse(sql(localStatus().DB_URL, `select json_build_object(
    'candidates',(select coalesce(json_agg(t order by id),'[]') from trip_bucket_list t where trip_id=${q(f.trip)}),
    'votes',(select coalesce(json_agg(t order by candidate_id,member_id),'[]') from candidate_votes t where trip_id=${q(f.trip)}),
    'itinerary',(select coalesce(json_agg(t order by id),'[]') from trip_itinerary t where trip_id=${q(f.trip)}),
    'sources',(select coalesce(json_agg(t order by id),'[]') from import_sources t where trip_id=${q(f.trip)}));`, { readonly: true }));
}
async function open(page: Page, f: LocalFixture) {
  await page.goto(`/trip/${f.trip}/import`);
  await page.getByRole('button', { name: '從 AI 對話加入', exact: true }).click();
}
async function preview(page: Page, count: number, confirmable: number) {
  await page.getByRole('button', { name: '預覽候選', exact: true }).click();
  await expect(page.getByRole('heading', { name: '匯入預覽', exact: true })).toBeVisible();
  await expect(page.locator('.import-item')).toHaveCount(count);
  await expect(page.getByText(`已選 0／${confirmable}`, { exact: true })).toBeVisible();
  await expect(page.locator('.import-item input:checked')).toHaveCount(0);
  await expect(page.locator('.import-item input:not(:disabled)')).toHaveCount(confirmable);
  await expect(page.getByRole('button', { name: '確認所選項目', exact: true })).toBeDisabled();
}
async function screenshots(page: Page, state: string) {
  const original = page.viewportSize();
  try {
    for (const [width, height] of [[390, 844], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await shot(page, `ai-chatgpt-${state}-${width}x${height}`);
    }
  } finally { if (original) await page.setViewportSize(original); }
}

test('ChatGPT A08: bare and single fence preserve 11 unconfirmed candidates and preview writes nothing', async ({ page }) => {
  test.setTimeout(240_000);
  const f = await makeFixture();
  try {
    const before = snapshot(f);
    expect(before).toEqual({ candidates: [], votes: [], itinerary: [], sources: [] });
    const explicit = input.candidates.flatMap(c => c.sources ?? []);
    expect(input.candidates).toHaveLength(11);
    expect(explicit).toHaveLength(2);
    expect(explicit.filter(s => s.url)).toHaveLength(1);
    await preventExternalTraffic(page);
    await signIn(page, f.owner);
    await open(page, f);
    for (const [format, text] of [['bare', reply], ['fenced', '```json\n' + reply + '\n```']]) {
      if (format === 'fenced') {
        await page.getByRole('button', { name: '重新選擇', exact: true }).click();
        await expect(page.getByLabel('貼上 AI 回覆')).toBeVisible();
      }
      await page.getByLabel('貼上 AI 回覆').fill(text);
      await expect(page.getByLabel('貼上 AI 回覆')).toHaveValue(text);
      await preview(page, 11, 11);
      const cards = page.locator('.import-item');
      await expect(cards.getByText('待查', { exact: true })).toHaveCount(11);
      await expect(cards.getByText('預估 KRW 0', { exact: true })).toHaveCount(1);
      const named = (name: string) => cards.filter({ has: page.getByRole('heading', { name, exact: true }) });
      await expect(named('漢江公園').getByText('預估 KRW 0', { exact: true })).toBeVisible();
      for (const name of ['景福宮', '廣藏市場']) {
        await expect(named(name).getByText('費用待查', { exact: true })).toBeVisible();
        await expect(named(name).getByText(/^預估 /)).toHaveCount(0);
      }
      // Count rendered provenance records, including collapsed details, separately
      // from the two explicit input sources. Every record must remain unconfirmed.
      await expect(cards.locator('.import-source')).toHaveCount(12);
      await expect(cards.getByRole('button', { name: '來源紀錄 1', exact: true })).toHaveCount(10);
      await expect(cards.getByRole('button', { name: '來源紀錄 2', exact: true })).toHaveCount(1);
      for (const source of await cards.locator('.import-source').all()) {
        await expect(source.locator('small')).toContainText('查證狀態：待查');
        await expect(source.locator('small')).toContainText('最後查證：未知');
      }
      await expect(page.getByText('每個新預覽從 0 筆開始選取。來源紀錄包含系統補上的對話出處，不代表獨立查證。', { exact: true })).toBeVisible();
      const ddp = named('東大門設計廣場');
      await ddp.getByRole('button', { name: '來源紀錄 2', exact: true }).click();
      await expect(ddp.locator('.import-source')).toHaveCount(2);
      for (const source of explicit) {
        const record = ddp.locator('.import-source').filter({ has: page.getByText(source.title, { exact: true }) });
        await expect(record).toBeVisible();
        await expect(record).toContainText(source.claim!);
      }
      await expect(cards.locator('.import-source p').filter({ hasText: /^https:\/\// })).toHaveCount(1);
      await expect(ddp.getByText('https://example.com/seoul-notes', { exact: true })).toBeVisible();
      expect(snapshot(f)).toEqual(before);
      test.info().annotations.push({ type: 'source-counts', description: `${format}: input explicit=2; converted=12; system-added=10; independent verification=0; confirmable=11` });
      if (format === 'bare') await screenshots(page, 'a08-preview-0');
      // A fresh fenced preview must reset a real prior selection, not just rerender 0.
      for (const n of [1, 2, 3]) await page.getByLabel(`選取 candidate-${n}`, { exact: true }).check();
      await expect(page.getByText('已選 3／11', { exact: true })).toBeVisible();
    }
    expect(snapshot(f)).toEqual(before);
    await page.reload();
    await expect(page.locator('.import-history-card')).toHaveCount(0);
    expect(snapshot(f)).toEqual(before);
  } finally { await f.cleanup(); }
});

async function assertReceipt(page: Page, trip: string) {
  const receipt = page.locator('.import-receipt');
  await expect(page.getByRole('heading', { name: '匯入收據', exact: true })).toBeVisible();
  await expect(receipt).toContainText('本機合成資料庫 新增 3 筆、更新 0 筆、未匯入 6 筆');
  await expect(receipt.locator('.import-results > div')).toHaveCount(3);
  await expect(receipt.getByRole('heading', { name: '未勾選 6 筆（未匯入，可重新預覽再加入）', exact: true })).toBeVisible();
  await expect(receipt.getByText(/：未勾選，未匯入$/)).toHaveCount(6);
  await expect(receipt).toContainText('重複略過 1 筆');
  await expect(receipt.getByRole('link', { name: '查看候選池', exact: true })).toHaveAttribute('href', `/trip/${trip}/plan`);
}

test('built-in synthetic sample: choose exactly 3 of 9, receipt and history keep exactly three candidates', async ({ page }) => {
  test.setTimeout(240_000);
  // A separate fixture creates a NEW blank practice trip and isolated test accounts.
  const f = await makeFixture();
  try {
    const before = snapshot(f);
    expect(before).toEqual({ candidates: [], votes: [], itinerary: [], sources: [] });
    await preventExternalTraffic(page);
    await signIn(page, f.owner);
    await open(page, f);
    await page.getByRole('button', { name: '載入合成範例', exact: true }).click();
    expect(JSON.parse(await page.getByLabel('貼上 AI 回覆').inputValue())).toEqual(aiSample);
    await preview(page, 10, 9);
    await expect(page.getByLabel('選取 candidate-9', { exact: true })).toBeDisabled();
    expect(snapshot(f)).toEqual(before);
    await screenshots(page, 'sample-preview-0');
    for (const n of [1, 2, 3]) await page.getByLabel(`選取 candidate-${n}`, { exact: true }).check();
    await expect(page.getByText('已選 3／9', { exact: true })).toBeVisible();
    await expect(page.locator('.import-item input:checked')).toHaveCount(3);
    await screenshots(page, 'sample-preview-3');
    expect(snapshot(f)).toEqual(before);
    await page.getByRole('button', { name: '確認所選項目', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '套用至 本機合成資料庫', exact: true }).click();
    await assertReceipt(page, f.trip);
    await expect.poll(() => snapshot(f).candidates.length).toBe(3);
    const after = snapshot(f);
    expect(after.votes).toEqual(before.votes);
    expect(after.itinerary).toEqual(before.itinerary);
    await screenshots(page, 'sample-receipt');
    await page.reload();
    await expect(page.locator('.import-history-card')).toHaveCount(1);
    await page.getByRole('button', { name: '查看收據', exact: true }).click();
    await assertReceipt(page, f.trip);
    expect(snapshot(f)).toEqual(after);
  } finally { await f.cleanup(); }
});
