import { openExpense } from '../helpers/expense-entry';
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
  test('new expense query opens once and is removed before refresh', async ({ page }) => {
    await page.goto(`/trip/${id(41)}/expense?new=1`);
    const modal = page.getByRole('dialog', { name: '新增支出紀錄', exact: true });
    await expect(modal).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/trip/${id(41)}/expense$`));
    await modal.getByRole('button', { name: '取消', exact: true }).click();
    await expect(modal).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Synthetic custom dinner', exact: true })).toBeVisible();
    await expect(modal).toHaveCount(0);
  });
  test('adds and edits an expense with numeric amount and participant payload', async ({ page, mock }, info) => {
    await page.goto(`/trip/${id(41)}/expense`);
    await expect(page.getByRole('heading', { name: 'Synthetic custom dinner', exact: true })).toBeVisible();
    await openExpense(page);
    const modal = page.locator('.modal-content');
    await modal.getByPlaceholder('例如：晚餐、油錢').fill('Synthetic browser snack');
    await modal.getByPlaceholder('0', { exact: true }).fill('200');
    await modal.getByRole('radiogroup', { name: '代墊成員', exact: true }).getByRole('radio', { name: 'FixtureBeta', exact: true }).click();
    await modal.getByRole('button', { name: '儲存', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Synthetic browser snack', exact: true })).toBeVisible();
    expect(mock.writes.find(w => w.table === 'trip_expenses' && w.method === 'POST')?.body).toEqual([expect.objectContaining({ trip_id: id(41), item_name: 'Synthetic browser snack', amount: 200, payer: 'FixtureBeta', participants: ['FixtureBeta', 'FixtureShared'], split_type: 'equal', split_details: null })]);
    await expect(modal).toHaveCount(0);
    await page.locator('.expense-row').filter({ hasText: 'Synthetic browser snack' }).getByText('更多', { exact: true }).click();
    const edit = page.getByRole('heading', { name: 'Synthetic browser snack', exact: true }).locator('xpath=ancestor::div[contains(@class,"group")]').getByTitle('編輯', { exact: true });
    // Native nearest-edge autoscroll can leave the target under fixed BottomTabs.
    // Center the control as a user would, then retain native pointer targeting checks.
    await edit.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
    if (info.project.name === 'desktop-chromium') await edit.click();
    else {
      await expect(edit).toBeVisible();
      // A focused mobile form can pan visualViewport. Native touch coordinates
      // must account for that offset while retaining actual hit-testing.
      const point = await edit.evaluate(button => {
        const r = button.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
        if (!button.contains(document.elementFromPoint(x, y))) throw new Error('Expense edit button is covered');
        const vx = x - (visualViewport?.offsetLeft ?? 0), vy = y - (visualViewport?.offsetTop ?? 0);
        if (vx < 0 || vy < 0 || vx >= (visualViewport?.width ?? innerWidth) || vy >= (visualViewport?.height ?? innerHeight))
          throw new Error('Expense edit button is outside viewport');
        return { x: vx, y: vy };
      });
      await page.touchscreen.tap(point.x, point.y);
    }
    await modal.getByPlaceholder('0', { exact: true }).fill('240');
    await modal.getByRole('button', { name: '儲存', exact: true }).click();
    await expect.poll(() => mock.writes.some(w => w.table === 'trip_expenses' && w.method === 'PATCH' && (w.body as { amount: number }).amount === 240)).toBe(true);
  });
  test.describe('shared-group historical settlement',()=> {
  test.use({member:23});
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
  });
  test('Hotfix safe roster — personal memo tab should exist for circle member', async ({ page }) => {
    await page.goto(`/trip/${id(41)}/memo`);
    await expect(page.getByText('Synthetic shared memo', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'FixtureBeta 的清單', exact: true })).toBeVisible();
  });
});

for (const table of ['group_members', 'trip_memos']) {
  test(`memo ${table} query failure shows error and can retry`, async ({ page }) => {
    let failed = true;
    await page.route(`**/rest/v1/${table}?**`, async route => {
      if (failed) await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Synthetic query failure' }) });
      else await route.fallback();
    });
    await page.goto(`/trip/${id(41)}/memo`);
    // Group membership now gates the route before memo queries may render.
    // Keep the failure and recovery assertions at the first enforcing boundary.
    if (table === 'group_members') {
      await expect(page.getByRole('alert').filter({ hasText: '無法存取旅程' })).toContainText('旅程不存在、未獲授權，或連線失敗。');
      await expect(page.getByRole('button', { name: '🌟 共用筆記', exact: true })).toHaveCount(0);
    } else {
      await expect(page.getByRole('alert', { name: '載入錯誤' })).toContainText('備忘錄資料載入失敗');
    }
    await expect(page.getByText('目前沒有文字備忘錄', { exact: true })).toHaveCount(0);
    failed = false;
    await page.getByRole('button', { name: '重試', exact: true }).click();
    await expect(page.getByRole('button', { name: '🌟 共用筆記', exact: true })).toBeVisible();
    await expect(page.getByRole('alert', { name: '載入錯誤' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '無法存取旅程', exact: true })).toHaveCount(0);
  });
}
