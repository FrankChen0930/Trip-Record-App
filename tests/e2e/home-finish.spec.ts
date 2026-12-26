import { phase4aDayTests } from './phase4a-days';
import { test, expect, id } from './mock';
import type { Locator, Page } from '@playwright/test';
import { expectUnbrokenTransportTimes } from '../helpers/today-card';
import { todayMidnightTests } from './today-midnight';

todayMidnightTests();

test.use({ phase1: true, member: 21, clockTime: '2026-12-25T23:30:00Z', timezoneId: 'America/Los_Angeles' });
test.beforeEach(async ({ mock }) => {
  Object.assign(mock.tables.trips.find(t => t.id === id(41))!, {
    name: '合成韓國行・首頁驗證', cover_url: null,
    start_date: '2026-12-26', end_date: '2026-12-30', start_timezone: 'Asia/Seoul', end_timezone: 'Asia/Seoul', lifecycle: 'ongoing', manual_lifecycle: null,
  });
  mock.tables.trip_participants.push({ trip_id: id(41), member_id: id(21), kind: 'group_member' });
  mock.tables.trip_itinerary = mock.tables.trip_itinerary.filter(i => i.trip_id !== id(41));
  for (const [n, day, start, end, location] of [[910, 1, '09:00:00', '10:00:00', '合成晨間散步'], [911, 1, '14:00:00', '15:00:00', '合成午後展館'], [912, 2, '10:00:00', '11:00:00', '合成明日公園']] as const) {
    mock.tables.trip_itinerary.push({ id: id(n), trip_id: id(41), day, start_time: start, end_time: end, location, transport_type: '步行', item_type: 'activity', note: null, map_url: null, lat: null, lng: null });
  }
  mock.tables.flight_segments.push({ id: id(920), trip_id: id(41), flight_no: 'SY201', dep_airport: 'PUS', arr_airport: 'TPE', dep_local: '2026-12-30T18:00', dep_tz: 'Asia/Seoul', arr_local: '2026-12-30T19:40', arr_tz: 'Asia/Taipei', version: 1 });
  mock.tables.flight_segment_passengers.push({ segment_id: id(920), member_id: id(21) });
});

async function hitAndClick(page: Page, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  await expect(target).toBeVisible();
  // A partly visible control can still sit behind the fixed phone navigation.
  await target.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
  const hit = await target.evaluate(el => {
    const r = el.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { width: r.width, height: r.height, hit: !!at && (at === el || el.contains(at)) };
  });
  expect(hit.width).toBeGreaterThanOrEqual(44);
  expect(hit.height).toBeGreaterThanOrEqual(44);
  expect(hit.hit).toBe(true);
  await target.click();
}

test('trip home screenshots at phone and desktop widths', async ({ page, mock }, info) => {
  for (const row of mock.tables.trip_itinerary) { row.lat = null; row.lng = null; }
  await page.goto(`/trip/${id(41)}`);
  await expect(page.getByRole('heading', { name: '今天', exact: true })).toBeVisible();
  await expect(page.getByTestId('travel-today')).toContainText('合成晨間散步');
  for (const width of [360, 390, 430, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `test-results/finish/${process.env.TRIP_FINISH_STAGE ?? 'after'}-${info.project.name}-${width}-sky.png`, fullPage: true });
  }
  for (const theme of ['postcard', 'aurora', 'sky']) {
    await page.evaluate(value => document.documentElement.setAttribute('data-app-theme', value), theme);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `test-results/finish/${process.env.TRIP_FINISH_STAGE ?? 'after'}-${info.project.name}-${width}-${theme}.png`, fullPage: true });
    }
  }
});

test('next stop uses trip TZ and transport explicitly labels date and zones', async ({ page }) => {
  await page.goto(`/trip/${id(41)}`);
  const today = page.getByTestId('travel-today');
  await expect(today.getByRole('heading', { name: '下一站', exact: true })).toBeVisible();
  await expect(today).toContainText('09:00 合成晨間散步');
  await expect(page.locator('.detail-companions')).toContainText('Day 1 / 5');
  await expect(page.getByRole('group', { name: '選擇行程日期' }).getByRole('button', { name: /^Day 1 / })).toContainText('今天');
  await expect(today).toContainText('12/30 · 18:00 韓國時間 → 19:40 台灣時間');
  for (const width of [360, 390, 430, 1440]) for (const theme of ['sky', 'postcard', 'aurora']) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(value => document.documentElement.dataset.appTheme = value, theme);
    await expectUnbrokenTransportTimes(today.locator('.today-transport'), ['18:00 韓國時間', '19:40 台灣時間']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

for (const [time, label] of [['2026-12-26T00:30Z', '進行中'], ['2026-12-26T06:00Z', '今天的行程已結束']] as const) test.describe(label, () => {
  test.use({ clockTime: time });
  test('trip local status and later-day jump', async ({ page }) => {
    await page.goto(`/trip/${id(41)}`);
    const today = page.getByTestId('travel-today');
    await expect(today.getByRole('heading', { name: label, exact: true })).toBeVisible();
    if (label !== '今天的行程已結束') return;
  await today.getByRole('button', { name: '看 Day 2 行程' }).click();
  await expect(page.getByRole('group', { name: '選擇行程日期' }).getByRole('button', { name: /^Day 2 / })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('article', { name: /合成明日公園/ })).toBeVisible();
  });
});

test('empty and untimed days remain independent of tickets', async ({ page, mock }) => {
  mock.tables.trip_itinerary = mock.tables.trip_itinerary.filter(i => i.trip_id !== id(41));
  // A ticket does not create an itinerary stop.
  mock.tables.wallet_items.push({ id: id(930), trip_id: id(41), title: '合成獨立票券', category: 'ticket', use_local: '2026-12-26T17:00', tz: 'Asia/Seoul', reservation_status: 'reserved', ticket_status: 'received', payment_status: 'unpaid', version: 1 });
  mock.tables.wallet_item_holders.push({ wallet_item_id: id(930), member_id: id(21) });
  await page.goto(`/trip/${id(41)}`);
  const today = page.getByTestId('travel-today');
  await expect(today.getByRole('heading', { name: '今天還沒排行程', exact: true })).toBeVisible();
  await expect(today).toContainText('合成獨立票券');
  mock.tables.trip_itinerary.push({ id: id(940), trip_id: id(41), day: 1, start_time: null, end_time: null, location: '合成未定散步', item_type: 'activity', transport_type: '步行' });
  await page.reload();
  await expect(today.getByRole('heading', { name: '時間待定', exact: true })).toBeVisible();
});

test('today ticket rows say details and open the detail in one tap on both home pages', async ({ page, mock }) => {
  mock.tables.wallet_items.push({ id: id(930), trip_id: id(41), title: '合成當日預約', category: 'restaurant', use_local: '2026-12-26T17:00', tz: 'Asia/Seoul', reservation_status: 'reserved', ticket_status: 'not_received', payment_status: 'paid', version: 1 });
  mock.tables.wallet_item_holders.push({ wallet_item_id: id(930), member_id: id(21) });
  for (const path of [`/trip/${id(41)}`, '/']) {
    await page.goto(path);
    const today = page.getByTestId('travel-today');
    const ticket = today.getByRole('button', { name: /合成當日預約.*查看詳情/ });
    await expect(ticket).toBeVisible();
    await expect(today.getByRole('button', { name: /開啟/ })).toHaveCount(0);
    await hitAndClick(page, ticket);
    await expect(page.getByRole('dialog')).toContainText('合成當日預約');
    await expect(page.getByRole('link', { name: /開啟/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(ticket).toBeFocused();
    if (path === '/') await expectUnbrokenTransportTimes(today.locator('.today-home-extra'), ['18:00 韓國時間', '19:40 台灣時間']);
  }
});

test.describe('next-day transport', () => {
  test.use({ clockTime: '2026-12-29T00:00Z' });
  test('transport says tomorrow', async ({ page }) => {
    await page.goto(`/trip/${id(41)}`);
    await expect(page.getByTestId('travel-today')).toContainText('明天 · 18:00 韓國時間');
  });
});

test.describe('after last stop evidence', () => {
  test.use({ clockTime: '2026-12-26T06:00Z' });
  test('two stops remain visible after their times finish', async ({ page }, info) => {
    await page.goto(`/trip/${id(41)}`);
    const today = page.getByTestId('travel-today');
    await expect(page.getByRole('article', { name: /合成晨間散步/ })).toBeAttached();
    await expect(page.getByRole('article', { name: /合成午後展館/ })).toBeAttached();
    if (process.env.TRIP_HOME_MODE === 'baseline') await expect(today).toContainText('今天沒有待開始的行程');
    else await expect(today.getByRole('heading', { name: '今天的行程已結束', exact: true })).toBeVisible();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({ path: `test-results/finish/${process.env.TRIP_FINISH_STAGE ?? 'after'}-finished-${info.project.name}-${width}-sky.png`, fullPage: true });
    }
  });
});

test('more has full feature names; Escape and browser back return focus; AI import takes two taps', async ({ page }, info) => {
  await page.goto(`/trip/${id(41)}`);
  const more = page.getByRole('button', { name: '更多', exact: true });
  await hitAndClick(page, more);
  const dialog = page.getByRole('dialog', { name: '更多', exact: true });
  for (const name of ['規劃', '照片', '日記', '注意事項', 'AI 匯入', '回收桶與版本']) await expect(dialog.getByRole('link', { name, exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '匯入試算表', exact: true })).toBeVisible();
  await page.screenshot({ path: `test-results/finish/more-${info.project.name}.png` });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0); await expect(more).toBeFocused();
  await hitAndClick(page, more); await page.goBack();
  await expect(dialog).toHaveCount(0); await expect(more).toBeFocused();
  const historyIndex = await page.evaluate(() => window.history.length);
  await hitAndClick(page, more);
  await hitAndClick(page, dialog.getByRole('link', { name: 'AI 匯入', exact: true }));
  await expect(page).toHaveURL(new RegExp(`/trip/${id(41)}/import$`));
  await expect(page.getByRole('heading', { name: 'AI 批次匯入', exact: true })).toBeVisible();
  // Navigation replaces the temporary sheet entry; returning needs only one back.
  expect(await page.evaluate(() => window.history.length)).toBe(historyIndex);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/trip/${id(41)}$`));
  await expect(page.getByRole('button', { name: '更多', exact: true })).toBeVisible();
});

for (const width of [360, 390, 430]) {
  test(`${width}px targets: floating add, search, sheet save with keyboard height, all bottom tabs`, async ({ page, mock }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/trip/${id(41)}`);
    const add = page.getByRole('button', { name: '新增行程', exact: true });
    await hitAndClick(page, add);
    const dialog = page.getByRole('dialog', { name: '新增行程', exact: true });
    await dialog.getByLabel('地點', { exact: true }).fill(`合成命中 ${width}`);
    await hitAndClick(page, dialog.getByRole('button', { name: /用 Google 定位/ }));
    await expect.poll(() => mock.writes.filter(w => w.table === 'places' && w.query.endsWith('/search')).length).toBe(1);
    // Model the visible screen above a keyboard, keeping a text input focused.
    await page.setViewportSize({ width, height: 420 });
    await dialog.getByPlaceholder('備註...').fill('合成鍵盤儲存');
    await expect(dialog.getByPlaceholder('備註...')).toBeFocused();
    await dialog.getByRole('button', { name: '儲存行程', exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/finish/keyboard-${info.project.name}-${width}.png` });
    await hitAndClick(page, dialog.getByRole('button', { name: '儲存行程', exact: true }));
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => mock.tables.trip_itinerary.some(i => i.location === `合成命中 ${width}`)).toBe(true);
    await page.setViewportSize({ width, height: 844 });
    await hitAndClick(page, page.getByRole('button', { name: '更多', exact: true }));
    await hitAndClick(page, page.getByRole('button', { name: '匯入試算表', exact: true }));
    await page.locator('#spreadsheet-file').setInputFiles('tests/e2e/fixtures/itinerary.csv');
    await expect(page.getByRole('heading', { name: '預覽匯入內容', exact: true })).toBeVisible();
    await hitAndClick(page, page.getByRole('button', { name: '確認匯入 2 筆', exact: true }));
    await expect.poll(() => mock.tables.trip_itinerary.some(i => i.location === 'Synthetic CSV museum')).toBe(true);
    await expect(page.getByRole('dialog', { name: '匯入行程資料', exact: true })).toHaveCount(0);
    for (const [name, suffix] of [['日記', '/journal'], ['照片', '/photos'], ['支出', '/expense'], ['行程', ''], ['首頁', '/']] as const) {
      const tab = page.getByRole('navigation', { name: '主要功能', exact: true }).getByRole('link', { name, exact: true });
      await hitAndClick(page, tab);
      await expect(page).toHaveURL(suffix === '/' ? /\/$/ : new RegExp(`/trip/${id(41)}${suffix}$`));
    }
  });
}

test('Next indicator belongs to development only', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/trip/${id(41)}`);
  await expect(page.getByRole('heading', { name: '今天', exact: true })).toBeVisible();
  const indicator = page.locator('nextjs-portal').getByRole('button', { name: /Next.js Dev Tools/i });
  if (process.env.TRIP_HOME_MODE === 'baseline') await expect(indicator).toBeVisible();
  else await expect(indicator).toHaveCount(0);
  await page.screenshot({ path: `test-results/finish/indicator-${process.env.TRIP_HOME_MODE ?? 'dev'}-${info.project.name}-390.png`, fullPage: true });
});

phase4aDayTests();
