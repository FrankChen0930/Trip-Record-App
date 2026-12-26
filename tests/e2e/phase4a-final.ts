import { mkdirSync, writeFileSync } from 'node:fs';
import { test, expect, id, png } from './mock';
import { showCandidates } from '../helpers/plan-controls';
import type { Page } from '@playwright/test';

const directory = 'test-results/phase4a/final';
const tripPath = `/trip/${id(41)}`;
test.use({ phase1: true, member: 21, clockTime: '2026-12-26T16:00:00Z', timezoneId: 'America/Los_Angeles' });

async function capture(page: Page, name: string, width: number, theme: string) {
  await expect(page.locator('html')).toHaveAttribute('data-app-theme', theme);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `${directory}/${name}-${width}-${theme}.png`, fullPage: true, scale: 'css' });
}

for (const width of [360, 390, 430, 1440]) for (const theme of ['sky', 'postcard', 'aurora']) {
  test(`Phase 4A final screens ${width} ${theme}`, async ({ page, mock }) => {
    mkdirSync(directory, { recursive: true });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(`page: ${error.message}`));
    page.on('console', message => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => localStorage.setItem('app-theme', value), theme);
    await page.route(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/, route => route.fulfill({ contentType: 'image/png', body: png }));
    Object.assign(mock.tables.trips.find(trip => trip.id === id(41))!, {
      name: '合成韓國行・最終回歸', cover_url: null, legacy_eligible: false,
      start_date: '2026-12-26', end_date: '2026-12-30', start_timezone: 'Asia/Taipei', end_timezone: 'Asia/Taipei',
      lifecycle: 'ongoing', manual_lifecycle: null, active_plan_id: id(995),
    });
    mock.tables.trip_participants = [21, 22, 23].map(member => ({ trip_id: id(41), member_id: id(member), kind: 'group_member' }));
    mock.tables.trip_destination_settings = [];
    mock.tables.trip_plans = [{ id: id(995), trip_id: id(41), name: '合成正式方案', version: 1 }];
    mock.tables.trip_itinerary = [{ id: id(997), trip_id: id(41), plan_id: id(995), day: 2, start_time: '12:00', end_time: '13:00', location: '合成廣藏市場', transport_type: '步行', item_type: 'activity', lat: null, lng: null }];
    mock.tables.trip_bucket_list = Array.from({ length: 10 }, (_, index) => ({ id: id(960 + index), trip_id: id(41), title: `合成候選 ${index + 1}`, category: 'cafe', price: 0, created_at: `2026-12-01T00:00:${String(index).padStart(2, '0')}Z` }));

    await page.goto('/');
    await expect(page.getByTestId('travel-today')).toContainText('12:00 合成廣藏市場');
    await expect(page.locator(`[data-trip-card="${id(41)}"] .home-cover-status`)).toHaveText('旅行中 Day 2');
    await capture(page, 'app-home', width, theme);
    await page.getByTestId('travel-today').getByRole('link', { name: '看今天', exact: true }).click();
    const day2 = page.getByRole('group', { name: '選擇行程日期' }).getByRole('button', { name: /^Day 2 / });
    await expect(day2).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.detail-day-summary h2')).toContainText('Day 2');
    await expect(page.getByRole('article', { name: /合成廣藏市場/ })).toBeVisible();
    await capture(page, 'trip-home-day2', width, theme);

    await page.getByRole('button', { name: '更多', exact: true }).click();
    await page.getByRole('dialog').getByRole('link', { name: 'AI 匯入', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${tripPath}/import$`));
    await page.getByRole('button', { name: '從 AI 對話加入', exact: true }).click();
    await expect(page.getByLabel('提示詞全文')).toBeVisible();
    await capture(page, 'conversation-entry', width, theme);
    await page.getByRole('button', { name: '載入合成範例', exact: true }).click();
    await page.getByRole('button', { name: '預覽候選', exact: true }).click();
    await expect(page.locator('.import-item')).toHaveCount(10);
    await capture(page, 'preview', width, theme);
    for (const ref of [4, 5, 6, 7, 8, 10]) await page.getByLabel(`選取 candidate-${ref}`, { exact: true }).uncheck();
    await page.getByRole('button', { name: '確認所選項目', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '套用至 MOCK', exact: true }).click();
    await expect(page.locator('.import-receipt')).toContainText('MOCK 新增 3 筆');
    const receipt = page.locator('.import-receipt');
    await expect(receipt).toContainText('MOCK 新增 3 筆、更新 0 筆、未匯入 6 筆');
    await expect(receipt.getByRole('heading', { name: '未勾選 6 筆（未匯入，可重新預覽再加入）', exact: true })).toBeVisible();
    await expect(receipt.getByText(/：未勾選，未匯入$/)).toHaveCount(6);
    await expect(receipt).not.toContainText('確認後才會匯入');
    await expect(receipt).not.toContainText('待處理 6 筆');
    await expect(receipt.getByRole('button', { name: '重新預覽未匯入項目', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '查看收據', exact: true }).click();
    await expect(receipt.getByText(/：未勾選，未匯入$/)).toHaveCount(6);
    await capture(page, 'receipt', width, theme);
    await page.getByRole('link', { name: '看這批候選', exact: true }).click();
    await showCandidates(page);
    await expect(page.getByTestId(`candidate-${id(960)}`)).toBeVisible();
    await capture(page, 'candidate-pool', width, theme);
    // MOCK import workspace and planning tables are deliberately separate. The
    // pool screenshot verifies navigation and existing voting controls, not DB persistence.
    expect(mock.tables.trip_itinerary).toHaveLength(1);
    expect(mock.tables.trip_bucket_list).toHaveLength(10);
    writeFileSync(`${directory}/errors-${width}-${theme}.json`, JSON.stringify(errors, null, 2));
    expect(errors).toEqual([]);
  });
}
