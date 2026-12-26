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
    await expect(page.getByText(/^第 0 天 ·/).first()).toBeVisible();
  });
  });
  test('P2-4 — collapsed album link card stays in document flow and clears BottomTabs (mobile emulation)', async ({ page }, info) => {
    test.skip(info.project.name === 'desktop-chromium', 'Mobile-only geometry expectation; desktop has no BottomTabs');
    await page.goto(`/trip/${id(41)}/photos`);
    const input = page.getByPlaceholder('貼上外部相簿連結...');
    await expect(input).toBeHidden();
    await page.getByText('貼上相簿連結', { exact: true }).click();
    await expect(input).toBeVisible();
    const bar = page.locator('.photo-upload-bar');
    expect(await bar.evaluate(element => getComputedStyle(element).position)).toBe('static');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const tabs = page.locator('.btm-tabs');
    await expect(tabs).toBeVisible();
    const barRect = await bar.boundingBox(), tabsRect = await tabs.boundingBox();
    expect(barRect).not.toBeNull(); expect(tabsRect).not.toBeNull();
    expect(barRect!.y + barRect!.height, 'Album link card must scroll clear of navigation').toBeLessThanOrEqual(tabsRect!.y);
  });
});

test.describe('PRIVATE MEDIA — signed reads', () => {
  test('thumbnail grid and lightbox original use signed URLs, batch <=100; no public R2 requests',async({page,mock})=>{
    await page.goto(`/trip/${id(41)}/photos`);
    const image=page.locator('img[src*="mock-media/signed/"]').first();
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute('src',/_thumb\.webp\?signature=/);
    await image.click();
    await expect(page.locator('.lightbox-image')).toHaveAttribute('src',/\.jpg\?signature=/);
    expect(mock.writes.filter(w=>w.table==='media-urls').every(w=>(w.body as {photoIds:string[]}).photoIds.length<=100)).toBe(true);
    expect(mock.blocked.filter(url=>url.includes('r2.dev'))).toEqual([]);
  });
  test('private cover signs legacy URL and renders',async({page,mock})=>{
    await page.goto('/');
    await expect(page.locator('img[src*="mock-media/storage/trip-covers/"]').first()).toBeVisible();
    expect(mock.writes.some(w=>w.table==='storage-sign' && (w.body as {expiresIn:number}).expiresIn===900)).toBe(true);
  });
  test('legacy Supabase photo is signed; video uses original key for thumb requests',async({page,mock})=>{
    mock.tables.trip_photos.push({id:id(990),trip_id:id(41),day:1,is_storage:false,url:'http://127.0.0.1:54321/storage/v1/object/public/trip-photos/legacy/photo.jpg',created_at:'2026-12-24T00:00:00Z'});
    mock.tables.trip_photos.push({id:id(991),trip_id:id(41),day:1,is_storage:true,url:'',storage_path:`trips/${id(41)}/day1/video.mp4`,created_at:'2026-12-24T00:00:00Z'});
    const requests:string[]=[];page.on('request',req=>requests.push(req.url()));
    await page.goto(`/trip/${id(41)}/photos`);
    await expect(page.locator('img[src*="mock-media/storage/trip-photos/"]')).toBeVisible();
    await expect.poll(()=>requests.some(url=>url.includes('/day1/video.mp4?signature='))).toBe(true);
    expect(requests.some(url=>url.includes('video_thumb'))).toBe(false);
    expect(mock.blocked.filter(url=>url.includes('r2.dev'))).toEqual([]);
  });
  test('expired thumbnail refreshes once, then uses original fallback',async({page,mock})=>{
    let failures=0;
    await page.route('**/mock-media/signed/**_thumb.webp?*',async route=>{failures++;await route.fulfill({status:403});});
    await page.goto(`/trip/${id(41)}/photos`);
    await expect(page.locator('img[src*="/mock-media/signed/"][src*=".jpg?"]').first()).toBeVisible();
    const thumbBatches=mock.writes.filter(w=>w.table==='media-urls' && (w.body as {variant:string}).variant==='thumb');
    expect(thumbBatches.length).toBeGreaterThanOrEqual(2);
    expect(failures).toBeLessThanOrEqual(2);
  });
});
