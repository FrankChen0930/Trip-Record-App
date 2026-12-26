import { showBoard } from '../helpers/plan-controls';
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
    await showBoard(page);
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
    // Identify drop targets by day and time, independently of row height.
    const cells = page.locator('[data-slot-day="1"]');
    await expect(source).toBeVisible();
    await drag(page, source, cells.filter({has:page.getByRole('button',{name:'新增 Day 1 07:30 行程',exact:true})}));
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
    await drag(page, card, cells.filter({has:page.getByRole('button',{name:'新增 Day 1 08:00 行程',exact:true})}));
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
    await showBoard(page);
    await expect(page.getByText('Synthetic Korea restaurant', { exact: true })).toBeVisible();
    await expect(page.getByRole('alert', { name: '載入錯誤' })).toHaveCount(0);
  });
}


test.describe('R13 flag-off placement on a new trip', () => {
  test.use({ phase1: true, member: 21 });
  test('preserves candidate identity, lists, votes and private note after drag and reload', async ({ page, mock }) => {
    await page.setViewportSize({ width: 1365, height: 900 });
    const trip = mock.tables.trips.find(t => t.id === id(41))!;
    // Flag-off access uses group membership; this synthetic organizer belongs to Alpha.
    Object.assign(trip, { group_id: id(10), legacy_eligible: false, lifecycle: 'planning', active_plan_id: null });
    const candidate = mock.tables.trip_bucket_list.find(c => c.id === id(90))!;
    candidate.intent = 'must';
    mock.tables.candidate_lists.push({ id: id(980), trip_id: trip.id, name: '合成清單甲' }, { id: id(981), trip_id: trip.id, name: '合成清單乙' });
    mock.tables.candidate_list_items.push(...[980, 981].map(n => ({ trip_id: trip.id, candidate_id: candidate.id, list_id: id(n) })));
    mock.tables.candidate_votes.push({ trip_id: trip.id, candidate_id: candidate.id, member_id: id(21), preference: 3 }, { trip_id: trip.id, candidate_id: candidate.id, member_id: id(22), preference: 2 });
    mock.tables.candidate_private_notes.push({ trip_id: trip.id, candidate_id: candidate.id, member_id: id(21), note: '合成私註' });
    const tables = ['trip_bucket_list', 'candidate_list_items', 'candidate_votes', 'candidate_private_notes'];
    const saved = tables.map(t => structuredClone(mock.tables[t]));
    await page.goto(`/trip/${trip.id}/plan`);
    await expect(page.getByRole('region', { name: '候選與方案' })).toHaveCount(0);
    const source = page.getByRole('button').filter({ hasText: 'Synthetic palace' }).filter({ has: page.getByRole('heading', { name: /Synthetic palace/ }) });
    await expect(source).toBeVisible();
    await drag(page, source, page.locator('[data-slot-day="1"][data-slot-time="07:30"]'));
    await expect(page.getByText('行程已建立', { exact: true })).toBeVisible();
    const placement = mock.tables.trip_itinerary.find(i => i.candidate_id === candidate.id)!;
    expect(placement).toMatchObject({ plan_id: trip.active_plan_id, day: 1, start_time: '07:30', location: candidate.title });
    expect(placement.plan_id).toBeTruthy();
    expect(mock.writes.filter(w => w.table === 'app_pretrip_write')).toHaveLength(1);
    expect(mock.writes.filter(w => w.table === 'trip_bucket_list' && w.method === 'DELETE')).toEqual([]);
    expect(tables.map(t => mock.tables[t])).toEqual(saved);
    await page.reload();
    await expect(page.getByRole('heading', { name: /Synthetic palace/ })).toHaveCount(2);
    expect(tables.map(t => mock.tables[t])).toEqual(saved);
  });
});
