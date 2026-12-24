import { test, expect, id } from './mock';

test('locate target initializes a search and preserves manual search edits', async ({ page, mock }) => {
  await page.route('**/api/places/search', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ places: [] }) }));
  const item = mock.tables.trip_bucket_list.find(row => row.id === id(90))!;
  item.lat = null;
  item.lng = null;
  await page.goto(`/trip/${id(41)}/plan`);
  const card = page.getByRole('button').filter({ has: page.getByRole('heading', { name: /^Synthetic palace/ }) });
  const autoSearch = page.waitForRequest(req => new URL(req.url()).pathname === '/api/places/search' && req.postDataJSON().query === 'Synthetic palace');
  await card.getByTitle('用 Google 定位這個項目').click();
  await autoSearch;
  const input = page.getByPlaceholder('搜尋地點加入備選池…');
  await expect(input).toHaveValue('Synthetic palace');
  await input.fill('Synthetic alternate palace');
  const manualSearch = page.waitForRequest(req => new URL(req.url()).pathname === '/api/places/search' && req.postDataJSON().query === 'Synthetic alternate palace');
  await input.press('Enter');
  await manualSearch;
  await expect(input).toHaveValue('Synthetic alternate palace');
});
