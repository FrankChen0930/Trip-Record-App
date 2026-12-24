import { test, expect, id, png } from './mock';

test.describe('R3 UI regressions — synthetic backend only', () => {
  test.use({ member: 21 });

  test('R3-7 member creates with authorized default, edits with required group, no groups disables creation', async ({ page, mock }) => {
    await page.goto('/');
    await page.getByRole('button', { name: '建立旅程', exact: true }).click();
    const modal = page.locator('.modal-content');
    await expect(modal.getByRole('button', { name: '不設群組', exact: true })).toHaveCount(0);
    await expect(modal.getByRole('button', { name: /Synthetic Circle Beta/ })).toHaveCount(0);
    await modal.getByPlaceholder('2026 畢業環島').fill('R3 default group');
    await modal.locator('input[type=date]').first().fill('2027-01-01');
    await modal.locator('button[type=submit]').click();
    await expect(page.getByRole('button', { name: '編輯 R3 default group', exact: true })).toBeVisible();
    expect(mock.writes.find(w => w.table === 'trips' && w.method === 'POST')?.body).toEqual([expect.objectContaining({ group_id: id(10) })]);
    await page.getByRole('button', { name: '編輯 R3 default group', exact: true }).click();
    await expect(modal.getByRole('button', { name: '不設群組', exact: true })).toHaveCount(0);
    await modal.getByPlaceholder('2026 畢業環島').fill('R3 edited group');
    await modal.locator('button[type=submit]').click();
    await expect(page.getByRole('button', { name: '編輯 R3 edited group', exact: true })).toBeVisible();
    mock.tables.group_members.splice(0);
    await page.reload();
    await expect(page.getByRole('button', { name: '建立旅程', exact: true })).toBeDisabled();
    await expect(page.getByText('你尚未加入群組，無法建立旅程。請聯絡管理員。')).toBeVisible();
  });

  test('R3-8 zero-row trip update shows permission error and preserves form', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: '編輯 Synthetic Taiwan history', exact: true }).click();
    await page.route('**/rest/v1/trips?**', async route => {
      if (route.request().method() === 'PATCH') await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      else await route.fallback();
    });
    const modal = page.locator('.modal-content');
    await modal.getByPlaceholder('2026 畢業環島').fill('R3 forbidden rename');
    await modal.locator('button[type=submit]').click();
    await expect(page.getByText(/儲存失敗：操作未完成，可能已失去權限/)).toBeVisible();
    await expect(modal).toBeVisible();
    await expect(page.getByText('旅程變更已儲存', { exact: true })).toHaveCount(0);
  });

  test('R3-8 roster query error is visible to expense users', async ({ page }) => {
    await page.route('**/rest/v1/rpc/app_list_members', route => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: 'synthetic denied roster' }) }));
    await page.goto(`/trip/${id(40)}/expense`);
    await expect(page.getByRole('alert').filter({ hasText: '成員名冊載入失敗' })).toBeVisible({ timeout: 20000 });
  });

  for (const status of [404, 503]) {
    test(`R3-9 Data API ${status} shows maintenance and retry recovers`, async ({ page }) => {
      let unavailable = true;
      await page.route('**/rest/v1/rpc/app_claim_member_by_verified_email', async route => {
        if (unavailable) await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ message: 'synthetic unavailable' }) });
        else await route.fallback();
      });
      await page.goto('/');
      await expect(page.getByRole('heading', { name: '服務維護中，請稍後再試', exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: '尚未獲得授權', exact: true })).toHaveCount(0);
      unavailable = false;
      await page.getByRole('button', { name: '重試', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Synthetic Taiwan history', exact: true }).first()).toBeVisible();
    });
  }

  test('R3-9 Data API outage after authorization shows maintenance on trips and roster queries', async ({ page }) => {
    await page.clock.install();
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Synthetic Taiwan history', exact: true }).first()).toBeVisible();
    await page.route('**/rest/v1/trips?**', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'synthetic maintenance' }) }));
    // Queries remain fresh for 30 seconds; advance the synthetic browser clock before reconnecting.
    await page.clock.fastForward(31_000);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByRole('alert').filter({ hasText: '服務維護中，請稍後再試' })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('還沒有旅程紀錄', { exact: true })).toHaveCount(0);
    await page.route('**/rest/v1/rpc/app_list_members', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'synthetic roster maintenance' }) }));
    await page.goto('/members');
    await expect(page.getByRole('alert').filter({ hasText: '服務維護中，請稍後再試' })).toBeVisible({ timeout: 20000 });
  });

  test('R3-9 unreachable network is maintenance and retry recovers', async ({ page }) => {
    let unavailable = true;
    await page.route('**/rest/v1/rpc/app_claim_member_by_verified_email', async route => {
      if (unavailable) await route.abort('failed');
      else await route.fallback();
    });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '服務維護中，請稍後再試', exact: true })).toBeVisible();
    unavailable = false;
    await page.getByRole('button', { name: '重試', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Synthetic Taiwan history', exact: true }).first()).toBeVisible();
  });

  test('R3-10 login explains preassigned email authorization', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByText('請使用管理員預先指定的信箱登入。', { exact: false })).toBeVisible();
    await expect(page.getByText(/PIN|認領畫面/)).toHaveCount(0);
  });

  test('R3-2 cover is uploaded after new trip ID exists, inside authorized trip path', async ({ page, mock }) => {
    await page.goto('/');
    await page.getByRole('button', { name: '建立旅程', exact: true }).click();
    const modal = page.locator('.modal-content');
    await modal.getByPlaceholder('2026 畢業環島').fill('R3 covered journey');
    await modal.locator('input[type=date]').first().fill('2027-02-01');
    await modal.locator('input[type=file]').setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: png });
    expect(mock.writes.filter(w => w.table === 'cover-storage')).toHaveLength(0);
    await modal.locator('button[type=submit]').click();
    await expect(page.getByRole('button', { name: '編輯 R3 covered journey', exact: true })).toBeVisible();
    const created = mock.tables.trips.find(trip => trip.name === 'R3 covered journey');
    const upload = mock.writes.find(w => w.table === 'cover-storage');
    expect(upload?.query).toContain(`/covers/${created?.id}/`);
    expect(mock.writes.indexOf(upload!)).toBeGreaterThan(mock.writes.findIndex(w => w.table === 'trips' && w.method === 'POST'));
    expect(mock.writes.some(w => w.table === 'trips' && w.method === 'PATCH' && (w.body as Record<string, unknown>).cover_url)).toBe(true);
  });
});
