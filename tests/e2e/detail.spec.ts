import { test, expect, id } from './mock';
test.describe('MOCK BACKEND — detail, stays, CSV and themes', () => {
  test('detail shows day one stops, ticket status and accommodation', async ({ page }) => {
    await page.goto(`/trip/${id(41)}`);
    await expect(page.getByRole('heading', { name: 'Synthetic Korea January', exact: true })).toBeVisible();
    await expect(page.getByRole('article', { name: /Synthetic Korea rail ticket/ })).toBeVisible();
    await expect(page.getByRole('article', { name: /Synthetic Korea restaurant/ })).toBeVisible();
    const stay = page.getByRole('region', { name: '今晚住宿' }).filter({ visible: true });
    await expect(stay.getByRole('heading', { name: 'Synthetic Korea hotel' })).toBeVisible();
    await expect(stay).toContainText('入住 15:00');
    await expect(stay).toContainText('退房 11:00');
    await expect(page.getByRole('progressbar', { name: '取票進度' })).toHaveAttribute('aria-valuenow', '1');
    await expect(page.getByRole('progressbar', { name: '取票進度' })).toHaveAttribute('aria-valuemax', '2');
    await page.getByRole('button', { name: /Day 2/ }).click();
    await expect(page.getByRole('article', { name: /Synthetic Korea museum/ })).toBeVisible();
    await expect(page.getByRole('article', { name: /Synthetic Korea restaurant/ })).toHaveCount(0);
  });
  test('CSV preview has two synthetic rows and writes nothing before confirmation', async ({ page, mock }) => {
    await page.goto(`/trip/${id(41)}`);
    await page.getByRole('button', { name: '匯入試算表', exact: true }).click();
    await page.locator('#spreadsheet-file').setInputFiles('tests/e2e/fixtures/itinerary.csv');
    await expect(page.getByRole('heading', { name: '預覽匯入內容' })).toBeVisible();
    await expect(page.getByText('Synthetic CSV museum', { exact: true })).toBeVisible();
    await expect(page.getByText('Synthetic CSV lunch', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '確認匯入 2 筆' })).toBeVisible();
    expect(mock.writes.filter(w => w.table === 'trip_itinerary' && w.method === 'POST')).toHaveLength(0);
  });
  test('switches all themes and persists selection', async ({ page }, info) => {
    await page.goto('/');
    if (info.project.name !== 'desktop-chromium') {
      await page.goto('/members');
      await page.getByRole('button', { name: '☰', exact: true }).click();
    }
    else await page.getByRole('button', { name: '切換主題' }).click();
    for (const [name, value] of [['明信片牆', 'postcard'], ['夜行極光', 'aurora'], ['晴空公路', 'sky']]) {
      await page.getByRole('button', { name, exact: true }).filter({ visible: true }).click();
      await expect(page.locator('html')).toHaveAttribute('data-app-theme', value);
      expect(await page.evaluate(() => localStorage.getItem('app-theme'))).toBe(value);
    }
  });
  test('Known Issue P0-B1 — mobile home must expose its sidebar/theme entry', async ({ page }, info) => {
    test.skip(info.project.name === 'desktop-chromium', 'Mobile home navigation expectation only');
    await page.goto('/');
    await expect(page.getByRole('region', { name: '我的旅程', exact: true }).getByRole('heading', { name: 'Synthetic Korea January', exact: true })).toBeVisible();
    test.fail(true, 'Known Issue P0-B1: docs/testing/TESTING_GUIDE.md — mobile CSS hides home sidebar trigger; BottomTabs has no theme entry');
    await expect(page.getByRole('button', { name: '開啟側欄', exact: true })).toBeVisible();
  });

});
