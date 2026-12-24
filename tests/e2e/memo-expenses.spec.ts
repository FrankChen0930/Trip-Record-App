import { test, expect, id } from './mock';
test.describe('MOCK BACKEND — memo, todo and expense', () => {
  test('creates and edits shared memo and toggles seeded todo', async ({ page, mock }) => {
    await page.goto(`/trip/${id(41)}/memo`);
    await expect(page.getByText('Synthetic shared memo', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '新增區塊' }).click();
    await page.getByPlaceholder('備忘錄標題 (選填)').fill('Synthetic title');
    await page.getByPlaceholder('內容...', { exact: false }).fill('Synthetic browser memo');
    await page.getByRole('button', { name: '完成', exact: true }).click();
    await expect(page.getByText('Synthetic browser memo', { exact: true })).toBeVisible();
    expect(mock.writes.find(w => w.table === 'trip_memos' && w.method === 'POST')?.body).toEqual([expect.objectContaining({ trip_id: id(41), type: 'text', member_id: null })]);
    await expect.poll(() => mock.writes.some(w => w.table === 'trip_memos' && w.method === 'PATCH' && (w.body as { content?: string }).content === 'Synthetic browser memo')).toBe(true);
    const todo = page.getByPlaceholder('待辦事項...');
    await expect(todo).toHaveValue('Synthetic packing todo');
    await todo.locator('..').locator('button').first().click();
    await expect.poll(() => mock.writes.some(w => w.table === 'trip_memos' && w.method === 'PATCH' && (w.body as { is_checked?: boolean }).is_checked === false)).toBe(true);
    await expect(page.getByRole('heading', { name: /核取清單/ })).toContainText('0/1');
  });
  test('adds and edits an expense with numeric amount and participant payload', async ({ page, mock }) => {
    await page.goto(`/trip/${id(41)}/expense`);
    await expect(page.getByRole('heading', { name: 'Synthetic custom dinner', exact: true })).toBeVisible();
    await page.locator('button.fab-button').click();
    const modal = page.locator('.modal-content');
    await modal.getByPlaceholder('例如：晚餐、油錢').fill('Synthetic browser snack');
    await modal.getByPlaceholder('0', { exact: true }).fill('200');
    await modal.locator('select').selectOption('FixtureBeta');
    await modal.getByRole('button', { name: '儲存', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Synthetic browser snack', exact: true })).toBeVisible();
    expect(mock.writes.find(w => w.table === 'trip_expenses' && w.method === 'POST')?.body).toEqual([expect.objectContaining({ trip_id: id(41), item_name: 'Synthetic browser snack', amount: 200, payer: 'FixtureBeta', participants: ['FixtureBeta', 'FixtureShared'], split_type: 'equal', split_details: null })]);
    await page.getByRole('heading', { name: 'Synthetic browser snack', exact: true }).locator('xpath=ancestor::div[contains(@class,"group")]').getByTitle('編輯', { exact: true }).click();
    await modal.getByPlaceholder('0', { exact: true }).fill('240');
    await modal.getByRole('button', { name: '儲存', exact: true }).click();
    await expect.poll(() => mock.writes.some(w => w.table === 'trip_expenses' && w.method === 'PATCH' && (w.body as { amount: number }).amount === 240)).toBe(true);
  });
  test('settlement shows exact seeded debt and repayment cancels custom share', async ({ page }) => {
    await page.goto(`/trip/${id(40)}/expense`);
    const settlement = page.getByText('最佳結清路徑', { exact: true }).locator('..').locator('..');
    await expect(settlement).toContainText('FixtureShared');
    await expect(settlement).toContainText('FixtureAlpha');
    await expect(settlement).toContainText('$300');
    await page.goto(`/trip/${id(41)}/expense`);
    await expect(page.getByText('目前帳目已平清', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Synthetic custom dinner', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Synthetic repayment', exact: true })).toBeVisible();
  });
  test('Known Issue P2-5 — personal memo tab should exist for circle member', async ({ page }) => {
    await page.goto(`/trip/${id(41)}/memo`);
    await expect(page.getByText('Synthetic shared memo', { exact: true })).toBeVisible();
    test.fail(true, 'Known Issue P2-5: docs/testing/TESTING_GUIDE.md — legacy trip_members.trip_id query');
    await expect(page.getByRole('button', { name: 'FixtureBeta 的清單', exact: true })).toBeVisible();
  });
});
