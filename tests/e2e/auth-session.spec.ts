import { test, expect, id } from './mock';

test.describe('MOCK BACKEND — Google-only session boundaries', () => {
  test.use({ member: 21 });

  test('sign-out unmounts private media, clears preferences and requires fresh signed URLs on next login', async ({ page, mock }) => {
    await page.goto(`/trip/${id(40)}/photos`);
    const image = page.locator('img[src*="mock-media/signed/"]').first();
    await expect(image).toBeVisible();
    const oldUrl = await image.getAttribute('src');
    await page.evaluate(() => {
      localStorage.setItem('my_member_id', 'synthetic-a');
      localStorage.setItem('plan-panel-sizes:v1', '{"map":0.6}');
      localStorage.setItem('trip_synthetic_dayZero', 'true');
      localStorage.setItem('trip_synthetic_photoDay', '2');
    });
    await page.getByRole('button', { name: '開啟選單', exact: true }).click();
    await page.getByRole('button', { name: '登出', exact: true }).click();
    await expect(page.getByRole('button', { name: '使用 Google 帳號登入', exact: true })).toBeVisible();
    await expect(page.locator('img[src*="mock-media"]')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Synthetic Taiwan history', exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => ['my_member_id', 'plan-panel-sizes:v1', 'trip_synthetic_dayZero', 'trip_synthetic_photoDay'].map(key => localStorage.getItem(key)))).toEqual([null, null, null, null]);
    await expect(page.getByRole('button', { name: /Email|寄送登入連結/ })).toHaveCount(0);
    await mock.changeSession(21);
    await expect(image).toBeVisible();
    expect(await image.getAttribute('src')).not.toBe(oldUrl);
  });

  test('A→B keeps A media hidden, loads only B trips/media and sends no further A token', async ({ page, mock }) => {
    await page.goto(`/trip/${id(40)}/photos`);
    await expect(page.locator('img[src*="mock-media/signed/"]').first()).toBeVisible();
    const boundary = mock.requests.length;
    await mock.changeSession(22);
    await expect(page.getByRole('heading', { name: '無法存取旅程', exact: true })).toBeVisible();
    await expect(page.locator(`img[src*="${id(40)}"]`)).toHaveCount(0);
    await page.getByRole('link', { name: '返回首頁', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Synthetic Korea January', exact: true }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Synthetic Taiwan history', exact: true })).toHaveCount(0);
    await page.getByRole('heading', { name: 'Synthetic Korea January', exact: true }).first().click();
    await page.getByRole('button', { name: '開啟選單', exact: true }).click();
    await page.getByRole('link', { name: /照片紀錄/ }).click();
    await expect(page.locator(`img[src*="mock-media/signed/trips/${id(41)}"]`).first()).toBeVisible();
    await expect(page.locator(`img[src*="${id(40)}"]`)).toHaveCount(0);
    expect(mock.requests.slice(boundary).filter(req => req.authorization === 'Bearer mock-session-21')).toEqual([]);
    expect(mock.requests.slice(boundary).some(req => req.authorization === 'Bearer mock-session-22')).toBe(true);
  });

  test('late A media response cannot restore images after switch', async ({ page, mock }) => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let held = false;
    let finish!: () => void;
    const finished = new Promise<void>(resolve => { finish = resolve; });
    await page.route('**/api/photos/urls', async route => {
      const body = route.request().postDataJSON();
      if (body.variant !== 'original') return route.fallback();
      held = true;
      await gate;
      await route.fulfill({ json: Object.fromEntries(body.photoIds.map((photo: string) => [photo, { url: `http://127.0.0.1:54321/mock-media/late-a/${photo}`, expiresAt: Date.now() + 900000 }])) });
      finish();
    });
    await page.goto(`/trip/${id(40)}/photos`);
    await expect(page.locator('img[src*="mock-media/signed/"]').first()).toBeVisible();
    await expect.poll(() => held).toBe(true);
    await mock.changeSession(22);
    await expect(page.getByRole('heading', { name: '無法存取旅程', exact: true })).toBeVisible();
    release();
    await finished;
    // Let the fulfilled response and React Query notifications reach the DOM.
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(page.locator('img[src*="mock-media"]')).toHaveCount(0);
  });

  test('late A mutation cannot refill B query cache', async ({ page, mock }) => {
    const memo = { id: id(980), trip_id: id(40), type: 'text', title: null, content: 'A snapshot', member_id: null, sort_order: 0, is_checked: false, created_at: '2026-12-24T00:00:00Z' };
    mock.tables.trip_memos.push(memo);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let held = false;
    let finish!: () => void;
    const finished = new Promise<void>(resolve => { finish = resolve; });
    await page.route('**/rest/v1/trip_memos*', async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      held = true;
      await gate;
      await route.fulfill({ json: { ...memo, id: id(981), content: 'A late response' } });
      finish();
    });
    await page.goto(`/trip/${id(40)}/memo`);
    await expect(page.getByText('A snapshot', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '新增區塊', exact: true }).click();
    await expect.poll(() => held).toBe(true);
    memo.content = 'B fresh data';
    await mock.changeSession(23);
    await expect(page.getByText('B fresh data', { exact: true })).toBeVisible();
    release();
    await finished;
    // Let the fulfilled response and React Query notifications reach the DOM.
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(page.getByText('A late response', { exact: true })).toHaveCount(0);
    await expect(page.getByText('A snapshot', { exact: true })).toHaveCount(0);
    await expect(page.getByText('B fresh data', { exact: true })).toBeVisible();
  });

  test('TOKEN_REFRESHED for same user preserves DOM, media cache and preferences', async ({ page, mock }) => {
    await page.goto(`/trip/${id(40)}/photos`);
    const image = page.locator('img[src*="mock-media/signed/"]').first();
    await expect(image).toBeVisible();
    const url = await image.getAttribute('src');
    await image.evaluate(el => el.setAttribute('data-session-continuity', 'retained'));
    await page.evaluate(() => localStorage.setItem('trip_synthetic_photoDay', '2'));
    const claims = mock.requests.filter(req => req.url.includes('app_claim_member_by_verified_email')).length;
    const batches = mock.writes.filter(write => write.table === 'media-urls').length;
    await mock.changeSession(21, 'TOKEN_REFRESHED');
    await page.getByRole('button', { name: '開啟選單', exact: true }).click();
    // The live SDK subscriber must observe the refreshed session.
    await expect(page.getByText('refreshed@example.test', { exact: true })).toBeVisible();
    await expect(image).toHaveAttribute('data-session-continuity', 'retained');
    await expect(image).toHaveAttribute('src', url!);
    await expect(page.getByRole('button', { name: '使用 Google 帳號登入', exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('trip_synthetic_photoDay'))).toBe('2');
    expect(mock.requests.filter(req => req.url.includes('app_claim_member_by_verified_email'))).toHaveLength(claims);
    expect(mock.writes.filter(write => write.table === 'media-urls')).toHaveLength(batches);
  });
});

test.describe('MOCK BACKEND — first unbound Google session', () => {
  test.use({ member: null });
  test('new Google identity sees only unauthorized screen; all server API models reject it', async ({ page, mock }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: '使用 Google 帳號登入', exact: true })).toBeVisible();
    await mock.changeSession(99);
    await expect(page.getByRole('heading', { name: '尚未獲得授權', exact: true })).toBeVisible();
    await expect(page.locator('img[src*="mock-media"]')).toHaveCount(0);
    const statuses = await page.evaluate(async () => Promise.all(['photos/urls', 'photos/presign', 'photos/object', 'places/search', 'places/nearby', 'places/details', 'places/hours', 'places/import-list'].map(async path => (await fetch(`/api/${path}`, { method: path === 'photos/object' ? 'DELETE' : 'POST', headers: { Authorization: 'Bearer mock-session-99', 'Content-Type': 'application/json' }, body: '{}' })).status)));
    expect(statuses).toEqual(Array(8).fill(403));
    expect(mock.writes).toEqual([]);
  });
});
