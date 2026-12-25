import { test, expect, id } from './mock';
test.describe('MOCK BACKEND — trip create/edit', () => {
  test('creates a circle trip with dates and edits its name', async ({ page, mock }) => {
    await page.goto('/');
    await page.getByRole('button', { name: '建立旅程', exact: true }).click();
    const modal = page.locator('.modal-content');
    await modal.getByPlaceholder('2026 畢業環島').fill('Synthetic new journey');
    await modal.locator('input[type=date]').nth(0).fill('2027-01-15');
    await modal.locator('input[type=date]').nth(1).fill('2027-01-18');
    await modal.getByRole('button', { name: /Synthetic Circle Beta/ }).click();
    await modal.locator('button[type=submit]').click();
    await expect(page.getByRole('region', { name: '我的旅程', exact: true }).getByRole('heading', { name: 'Synthetic new journey', exact: true })).toBeVisible();
    const created = mock.writes.find(w => w.table === 'trips' && w.method === 'POST');
    expect(created?.body).toEqual([expect.objectContaining({ name: 'Synthetic new journey', start_date: '2027-01-15', end_date: '2027-01-18', group_id: id(11), cover_url: null })]);
    await page.getByRole('button', { name: '編輯 Synthetic new journey', exact: true }).click();
    await modal.getByPlaceholder('2026 畢業環島').fill('Synthetic edited journey');
    await modal.locator('button[type=submit]').click();
    await expect(page.getByRole('region', { name: '我的旅程', exact: true }).getByRole('heading', { name: 'Synthetic edited journey', exact: true })).toBeVisible();
    expect(mock.writes.find(w => w.table === 'trips' && w.method === 'PATCH')?.body).toMatchObject({ name: 'Synthetic edited journey', group_id: id(11) });
  });
});

test('membership flag off retains hotfix home/layout group gate despite a participant record', async ({ page, mock }) => {
  mock.tables.trip_participants = [{ trip_id: id(40), member_id: id(22), kind: 'cross_group' }];
  await page.goto('/');
  await expect(page.locator(`[data-trip-card="${id(41)}"]`)).toBeVisible();
  await expect(page.locator(`[data-trip-card="${id(40)}"]`)).toHaveCount(0);
  await page.goto(`/trip/${id(40)}`);
  await expect(page.getByRole('heading', { name: '無法存取旅程', exact: true })).toBeVisible();
  expect(mock.writes.filter(w => w.table === 'app_trip_role')).toHaveLength(0);
  expect(mock.blocked).toEqual([]);
});
