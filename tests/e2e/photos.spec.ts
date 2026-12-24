import { test, expect, id, png } from './mock';
test.describe('MOCK BACKEND — photo index and isolated object storage', () => {
  test('renders indexed photo and uploads image through mocked presign + PUT', async ({ page, mock }) => {
    await page.goto(`/trip/${id(41)}/photos`);
    await expect(page.locator('img[src*="mock-media"]').first()).toBeVisible();
    await page.locator('input[type=file]').setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: png });
    await expect.poll(() => mock.writes.filter(w => w.table === 'trip_photos' && w.method === 'POST').length).toBe(1);
    expect(mock.writes.find(w => w.table === 'presign')?.body).toMatchObject({ tripId: id(41), day: 1, withThumb: true });
    const puts = mock.writes.filter(w => w.table === 'object');
    expect(puts).toHaveLength(2);
    for (const put of puts) { expect(put.method).toBe('PUT'); expect(put.body).toMatchObject({ bytes: expect.any(Number), contentType: 'image/webp' }); expect((put.body as { bytes: number }).bytes).toBeGreaterThan(0); }
    expect(mock.writes.find(w => w.table === 'trip_photos' && w.method === 'POST')?.body).toEqual([expect.objectContaining({ trip_id: id(41), day: 1, is_storage: true, storage_path: `trips/${id(41)}/day1/mock.webp`, url: '' })]);
  });
  test.describe('shared-group historical photos',()=> {
  test.use({member:23});
  test('past-trip album renders Day 0 index and hides upload controls', async ({ page }) => {
    await page.goto(`/trip/${id(42)}/photos`);
    await expect(page.getByRole('button', { name: /全部回憶/ })).toBeVisible();
    await expect(page.locator('img[src*="mock-media"]').first()).toBeVisible();
    await expect(page.getByPlaceholder('貼上外部相簿連結...')).toHaveCount(0);
    await expect(page.locator('input[type=file]')).toHaveCount(0);
    await expect(page.getByText(/^Day 0 ·/).first()).toBeVisible();
  });
  });
  test('Known Issue P2-4 — upload bar must not overlap BottomTabs (mobile emulation)', async ({ page }, info) => {
    test.skip(info.project.name === 'desktop-chromium', 'Mobile-only geometry expectation; desktop has no BottomTabs');
    await page.goto(`/trip/${id(41)}/photos`);
    const input = page.getByPlaceholder('貼上外部相簿連結...');
    await expect(input).toBeVisible();
    const bar = input.locator('xpath=ancestor::div[contains(@class,"fixed")]');
    const tabs = page.locator('.btm-tabs');
    await expect(tabs).toBeVisible();
    const barRect = await bar.boundingBox(), tabsRect = await tabs.boundingBox();
    expect(barRect).not.toBeNull(); expect(tabsRect).not.toBeNull();
    test.fail(true, 'Known Issue P2-4: docs/testing/TESTING_GUIDE.md — upload bar bottom-8 overlaps BottomTabs');
    expect(barRect!.y + barRect!.height, 'Entire upload bar must sit above navigation').toBeLessThanOrEqual(tabsRect!.y);
  });
});
