import { test, expect, id } from './mock';
import type { Locator, Page } from '@playwright/test';
async function drag(page: Page, source: Locator, target: Locator) {
  // Re-resolve the locator if React replaces the optimistic card while scrolling.
  await expect(async () => { await source.scrollIntoViewIfNeeded(); }).toPass({ timeout: 10_000 });
  await target.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  expect(from).not.toBeNull();
  const x = from!.x + from!.width / 2, y = from!.y + from!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 10, y, { steps: 3 });
  // Activation can auto-scroll the spreadsheet; locate the intended cell again.
  await target.scrollIntoViewIfNeeded();
  const to = await target.boundingBox();
  expect(to).not.toBeNull();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 10 });
  await page.mouse.up();
}
test.describe('MOCK BACKEND — planning board', () => {
  test('adds bucket item and edits itinerary time through UI', async ({ page, mock }) => {
    await page.goto(`/trip/${id(41)}/plan`);
    await page.getByTitle('手動新增', { exact: true }).click();
    await page.getByPlaceholder('名稱 (例如: 春水堂)').fill('Synthetic browser bucket');
    await page.locator('.modal-content').getByRole('button', { name: '新增', exact: true }).click();
    await expect(page.getByText('Synthetic browser bucket', { exact: true })).toBeVisible();
    expect(mock.writes.find(w => w.table === 'trip_bucket_list' && w.method === 'POST')?.body).toEqual([expect.objectContaining({ trip_id: id(41), category: 'attraction', title: 'Synthetic browser bucket' })]);
    await page.getByText('Synthetic Korea restaurant', { exact: true }).click();
    await page.locator('.modal-content input[type=time]').fill('13:00');
    await page.locator('.modal-content').getByRole('button', { name: '儲存', exact: true }).click();
    await expect.poll(() => mock.writes.some(w => w.table === 'trip_itinerary' && w.method === 'PATCH' && (w.body as { start_time: string }).start_time === '13:00')).toBe(true);
    expect(mock.writes.find(w => w.table === 'trip_itinerary' && w.method === 'PATCH')?.query).toContain(`id=eq.${id(52)}`);
    await expect(page.getByText('Synthetic Korea restaurant', { exact: true })).toBeVisible();
  });
  test('drags bucket into day one and moves inserted itinerary to next slot', async ({ page, mock }, info) => {
    test.skip(info.project.name !== 'desktop-chromium', 'Mouse drag baseline on desktop; mobile plan add/edit covered separately, touch drag unverified');
    await page.goto(`/trip/${id(41)}/plan`);
    const source = page.getByRole('button').filter({ hasText: 'Synthetic palace' }).filter({ has: page.getByRole('heading', { name: /Synthetic palace/ }) });
    // Existing grid has no accessible cell names: scope exact known empty day-one rows.
    const cells = page.locator('div.h-28.group');
    await expect(source).toBeVisible();
    await drag(page, source, cells.nth(1));
    await expect.poll(() => mock.writes.filter(w => w.table === 'trip_bucket_list' && w.method === 'DELETE').length).toBe(1);
    const inserted = mock.writes.find(w => w.table === 'trip_itinerary' && w.method === 'POST');
    expect(inserted?.body).toEqual([expect.objectContaining({ trip_id: id(41), day: 1, start_time: '07:30', location: 'Synthetic palace', lat: 37.58, lng: 126.97, transport_type: '大眾運輸' })]);
    expect(mock.writes.find(w => w.table === 'trip_bucket_list' && w.method === 'DELETE')?.query).toContain(`id=eq.${id(90)}`);
    // Success is emitted after the mutation's refetch settles; wait for the
    // persisted card to replace its optimistic temporary DOM before dragging it.
    await expect(page.getByText('行程已建立', { exact: true })).toBeVisible();
    const insertedRow = mock.tables.trip_itinerary.find(row => row.location === 'Synthetic palace')!;
    const card = page.getByRole('button').filter({ has: page.getByRole('heading', { name: /^Synthetic palace/ }) });
    await expect(card).toBeVisible();
    await drag(page, card, cells.nth(2));
    await expect.poll(() => mock.writes.filter(w => w.table === 'trip_itinerary' && w.method === 'PATCH').length).toBe(1);
    const moved = mock.writes.find(w => w.table === 'trip_itinerary' && w.method === 'PATCH')!;
    expect(moved.query).toContain(`id=eq.${insertedRow.id}`);
    expect(moved.body).toEqual({ day: 1, start_time: '08:00' });
    expect((moved.body as { start_time: string }).start_time).not.toBe((inserted!.body as { start_time: string }[])[0].start_time);
    await expect(card).toContainText((moved.body as { start_time: string }).start_time);
  });
});

for (const table of ['trip_itinerary', 'trip_accommodations', 'trip_bucket_list']) {
  test(`plan ${table} query error shows retry instead of an empty board`, async ({ page }) => {
    let failed = true;
    await page.route(`**/rest/v1/${table}?**`, async route => {
      if (failed) await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Synthetic query failure' }) });
      else await route.fallback();
    });
    await page.goto(`/trip/${id(41)}/plan`);
    await expect(page.getByRole('alert', { name: '載入錯誤' })).toContainText('規劃資料載入失敗');
    await expect(page.getByTitle('手動新增', { exact: true })).toHaveCount(0);
    failed = false;
    await page.getByRole('button', { name: '重試', exact: true }).click();
    await expect(page.getByText('Synthetic Korea restaurant', { exact: true })).toBeVisible();
    await expect(page.getByRole('alert', { name: '載入錯誤' })).toHaveCount(0);
  });
}
