import { test, expect, id, png } from './mock';

// All requests are intercepted by the shared synthetic backend and loopback guards.
test.describe('R5 — unfinished operations terminate on identity change', () => {
  test.use({ member: 22 });

  test('delayed photo compression cannot presign or insert using B session', async ({ page, mock }) => {
    await page.addInitScript(() => {
      const state = { held: false, finished: false, release: () => {} };
      Object.assign(window, { r5Compression: state });
      const original = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
        if (state.held) return original.call(this, callback, type, quality);
        state.held = true;
        state.release = () => original.call(this, blob => { callback(blob); state.finished = true; }, type, quality);
      };
    });
    await page.goto(`/trip/${id(41)}/photos`);
    await expect(page.locator('img[src*="mock-media"]').first()).toBeVisible();
    await page.locator('input[type=file]').evaluate(element => element.setAttribute('data-r5-owner', 'a'));
    await page.locator('input[type=file]').setInputFiles({ name: 'demo-r5.png', mimeType: 'image/png', buffer: png });
    await page.waitForFunction(() => (window as unknown as { r5Compression: { held: boolean } }).r5Compression.held);
    await mock.changeSession(23);
    // Shared trip: B can still access it, so this proves client cancellation.
    await expect(page.locator('input[data-r5-owner=a]')).toHaveCount(0);
    await expect(page.locator('input[type=file]')).toHaveCount(1);
    await page.evaluate(() => (window as unknown as { r5Compression: { release: () => void } }).r5Compression.release());
    await page.waitForFunction(() => (window as unknown as { r5Compression: { finished: boolean } }).r5Compression.finished);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(mock.requests.filter(request => request.url.includes('/api/photos/presign'))).toEqual([]);
    expect(mock.writes.filter(write => write.table === 'trip_photos' && write.method === 'POST')).toEqual([]);
    await expect(page.locator('.toast-container')).not.toContainText(/SESSION_CHANGED|上傳失敗/);
  });

  test('slow original PUT followed by switch stops thumbnail, next file and DB insert', async ({ page, mock }) => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let held = false;
    let finish!: () => void;
    const finished = new Promise<void>(resolve => { finish = resolve; });
    const puts: string[] = [];
    await page.route('**/mock-put/*', async route => {
      puts.push(route.request().url()); held = true;
      await gate;
      await route.fulfill({ status: 200 }); finish();
    });
    await page.goto(`/trip/${id(41)}/photos`);
    await expect(page.locator('img[src*="mock-media"]').first()).toBeVisible();
    await page.locator('input[type=file]').evaluate(element => element.setAttribute('data-r5-owner', 'a'));
    await page.locator('input[type=file]').setInputFiles([
      { name: 'demo-a.png', mimeType: 'image/png', buffer: png },
      { name: 'demo-b.png', mimeType: 'image/png', buffer: png },
    ]);
    await expect.poll(() => held).toBe(true);
    await mock.changeSession(23);
    await expect(page.locator('input[data-r5-owner=a]')).toHaveCount(0);
    await expect(page.locator('input[type=file]')).toHaveCount(1);
    release(); await finished;
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(puts).toHaveLength(1);
    expect(mock.writes.filter(write => write.table === 'presign')).toHaveLength(1);
    expect(mock.writes.filter(write => write.table === 'trip_photos' && write.method === 'POST')).toEqual([]);
    expect(mock.requests.filter(request => request.url.includes('/api/photos/presign') && request.authorization === 'Bearer mock-session-23')).toEqual([]);
    await expect(page.locator('.toast-container')).not.toContainText(/SESSION_CHANGED|上傳失敗/);
  });

  test('memo delete pending autosave flush cannot DELETE after switching to B', async ({ page, mock }) => {
    const deletes: string[] = [];
    page.on('request', request => {
      if (request.method() === 'DELETE' && request.url().includes('/rest/v1/trip_memos')) deletes.push(request.url());
    });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let held = false;
    let finish!: () => void;
    const finished = new Promise<void>(resolve => { finish = resolve; });
    await page.route('**/rest/v1/trip_memos*', async route => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      held = true; await gate;
      await route.fulfill({ status: 204 }); finish();
    });
    await page.goto(`/trip/${id(41)}/memo`);
    const todo = page.getByPlaceholder('待辦事項...');
    await expect(todo).toHaveValue('Synthetic packing todo');
    await todo.fill('R5 pending synthetic memo');
    await expect.poll(() => held).toBe(true);
    await todo.locator('..').getByRole('button', { name: '刪除備忘錄', exact: true }).click();
    // The optimistic removal proves the delete action started while PATCH is held.
    await expect(todo).toHaveCount(0);
    await mock.changeSession(23);
    await expect(page.getByPlaceholder('待辦事項...')).toHaveValue('Synthetic packing todo');
    release(); await finished;
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(mock.writes.filter(write => write.table === 'trip_memos' && write.method === 'DELETE')).toEqual([]);
    expect(deletes).toEqual([]);
    await expect(page.locator('.toast-container')).not.toContainText(/SESSION_CHANGED|刪除備忘錄失敗|備忘錄儲存失敗/);
  });
});
