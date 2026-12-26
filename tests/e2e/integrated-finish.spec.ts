import { phase4aDayTests } from './phase4a-days';
import { test, expect, id, png } from './mock';
import type { Locator, Page } from '@playwright/test';
import { expectUnbrokenTransportTimes } from '../helpers/today-card';
import { showCandidates } from '../helpers/plan-controls';
import { mkdirSync, writeFileSync } from 'node:fs';
import { todayMidnightTests } from './today-midnight';

todayMidnightTests();

test.use({ phase1: true, member: 21, clockTime: '2026-12-26T00:30:00Z', timezoneId: 'America/Los_Angeles' });
const tripPath = `/trip/${id(41)}`;
const directory = 'test-results/finish/integrated';

test.beforeEach(async ({ mock, page }) => {
  mkdirSync(directory, { recursive: true });
  await page.route(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/, route => route.fulfill({ contentType: 'image/png', body: png }));
  Object.assign(mock.tables.trips.find(t => t.id === id(41))!, {
    name: '合成韓國行・整合驗證', cover_url: null, legacy_eligible: false,
    start_date: '2026-12-26', end_date: '2026-12-30', start_timezone: 'Asia/Seoul', end_timezone: 'Asia/Seoul',
    lifecycle: 'ongoing', manual_lifecycle: null, active_plan_id: id(950),
  });
  mock.tables.trip_participants = [22, 21, 23].map(member => ({ trip_id: id(41), member_id: id(member), kind: 'group_member' }));
  mock.tables.trip_plans.push({ id: id(950), trip_id: id(41), name: '合成正式方案', version: 1 });
  mock.tables.trip_itinerary = [{ id: id(910), trip_id: id(41), plan_id: id(950), day: 1, start_time: '09:00', end_time: '10:00', location: '合成晨間散步', item_type: 'activity', transport_type: '步行', lat: null, lng: null }];
  mock.tables.trip_bucket_list = Array.from({ length: 10 }, (_, i) => ({ id: id(960 + i), trip_id: id(41), title: `合成候選 ${i + 1}`, category: 'cafe', price: 0, created_at: `2026-12-01T00:00:${String(i).padStart(2, '0')}Z` }));
  mock.tables.trip_expenses = [];
  mock.tables.flight_segments.push({ id: id(920), trip_id: id(41), flight_no: 'SY201', dep_airport: 'PUS', arr_airport: 'TPE', dep_local: '2026-12-30T18:00', dep_tz: 'Asia/Seoul', arr_local: '2026-12-30T19:40', arr_tz: 'Asia/Taipei', version: 1 });
  mock.tables.flight_segment_passengers.push({ segment_id: id(920), member_id: id(21) });
  mock.tables.wallet_items.push({ id: id(980), trip_id: id(41), title: '合成當日入場預約', category: 'ticket', created_by: id(21), version: 1, use_local: '2026-12-26T14:00', tz: 'Asia/Seoul', reservation_status: 'reserved', payment_status: 'paid', ticket_status: 'received' });
  mock.tables.wallet_item_holders.push({ wallet_item_id: id(980), member_id: id(21) });
  // A document exercises the real detail action; no ticket codes or private fields in screenshots.
  mock.tables.booking_private_details.push({ id: id(981), owner_member_id: id(21), ref_type: 'wallet_item', ref_id: id(980), ticket_url: 'https://example.test/synthetic.pdf', shared_with: [], version: 1 });
  await page.addInitScript(() => Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: (_ok: unknown, denied: (e: { code: number }) => void) => denied({ code: 1 }) }, configurable: true }));
});

async function hit(target: Locator) {
  await target.scrollIntoViewIfNeeded();
  await expect(target).toBeVisible();
  // A partly visible control can still sit behind the fixed phone navigation.
  await target.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
  const result = await target.evaluate(el => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { width: r.width, height: r.height, hit: !!top && (top === el || el.contains(top)) };
  });
  expect(result.width).toBeGreaterThanOrEqual(44);
  expect(result.height).toBeGreaterThanOrEqual(44);
  expect(result.hit).toBe(true);
}
async function tap(target: Locator) { await hit(target); await target.click(); }
async function capture(page: Page, name: string, width: number, theme: string) {
  await expect(page.locator('html')).toHaveAttribute('data-app-theme', theme);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `${directory}/${name}-${width}-${theme}.png`, fullPage: true });
}

for (const width of [360, 390, 430, 1440]) for (const theme of ['sky', 'postcard', 'aurora']) {
  test(`production sweep ${width} ${theme}`, async ({ page, mock }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => localStorage.setItem('app-theme', value), theme);
    await page.goto(tripPath);
    await expect(page.getByTestId('travel-today')).toContainText('合成晨間散步');
    const today = page.getByTestId('travel-today');
    await expectUnbrokenTransportTimes(today.locator('.today-transport'), ['18:00 韓國時間', '19:40 台灣時間']);
    const todayTicket = today.getByRole('button', { name: /合成當日入場預約.*查看詳情/ });
    await tap(todayTicket);
    await expect(page.getByRole('dialog')).toContainText('合成當日入場預約');
    await expect(page.getByRole('link', { name: '開啟文件', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0); await expect(todayTicket).toBeFocused();
    await capture(page, 'trip-home', width, theme);
    const floatingAdd = page.getByRole('button', { name: '新增行程', exact: true });
    const add = width < 1024 ? floatingAdd : page.getByRole('button', { name: '新增行程 · 加行程', exact: true });
    if (width >= 1024) await expect(floatingAdd).toBeHidden();
    await tap(add);
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel('地點', { exact: true }).fill('合成命中站');
    await hit(dialog.getByRole('button', { name: '儲存行程', exact: true }));
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(add).toBeFocused();
    const more = page.getByRole('button', { name: '更多', exact: true });
    await tap(more);
    dialog = page.getByRole('dialog', { name: '更多', exact: true });
    for (const item of await dialog.locator('a,button').all()) await hit(item);
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(more).toBeFocused();
    await tap(more); await page.goBack(); await expect(dialog).toHaveCount(0); await expect(more).toBeFocused();
    // Each visible tab must receive a real unforced click and arrive at its URL.
    const tabs = page.getByRole('navigation', { name: '主要功能', exact: true });
    if (width < 768) for (const [name, suffix] of [['日記', '/journal'], ['照片', '/photos'], ['支出', '/expense'], ['行程', ''], ['首頁', '/']] as const) {
      await tap(tabs.getByRole('link', { name, exact: true }));
      await expect(page).toHaveURL(suffix === '/' ? /\/$/ : new RegExp(`${tripPath}${suffix}$`));
    }
    await page.goto(`${tripPath}/plan`); await showCandidates(page);
    const first = page.getByTestId(`candidate-${id(960)}`);
    await expect(first).toBeVisible();
    await capture(page, 'planning-candidates', width, theme);
    for (const radio of await first.getByRole('radio').all()) await hit(radio);
    const place = first.getByRole('button', { name: '安排至此方案：排入', exact: true });
    await tap(place); await hit(page.getByRole('button', { name: '確認排入', exact: true }));
    await tap(page.getByRole('button', { name: '確認排入', exact: true }));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(mock.tables.trip_itinerary.some(row => row.candidate_id === id(960))).toBe(true);
    await page.goto(`${tripPath}/wallet`);
    const detail = page.getByRole('button', { name: /合成當日入場預約.*查看詳情/ });
    await expect(detail).toBeVisible(); await capture(page, 'wallet-list', width, theme);
    await tap(detail);
    await expect(page.getByRole('link', { name: '開啟文件', exact: true })).toBeVisible();
    await capture(page, 'ticket-detail', width, theme);
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0); await expect(detail).toBeFocused();
    await page.goto(tripPath); await page.getByRole('link', { name: '記一筆', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByPlaceholder('0', { exact: true }).fill('300');
    await page.getByRole('dialog').getByPlaceholder('例如：晚餐、油錢').fill('合成餐費');
    await hit(page.getByRole('button', { name: '儲存', exact: true }));
    await capture(page, 'expense-new', width, theme);
    await tap(page.getByRole('button', { name: '儲存', exact: true }));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '合成餐費', exact: true })).toBeVisible();
    expect(errors).toEqual([]); expect(mock.blocked).toEqual([]);
  });
}

test('production tap counts under the original defaults and the two non-default cases', async ({ page, mock }) => {
  const steps: Record<string, number> = {};
  let count = 0;
  const click = async (target: Locator) => { await target.click(); count++; };
  await page.goto('/');
  await expect(page.getByTestId('travel-today')).toContainText('合成當日入場預約');
  await click(page.getByTestId('travel-today').getByRole('button', { name: /合成當日入場預約.*查看詳情/ }));
  await expect(page.getByRole('dialog')).toBeVisible(); steps.ticketDetail = count; expect(count).toBe(1);
  for (const total of [3, 4]) {
    mock.tables.trip_participants = [22, 21, 23, 20].slice(0, total).map(member => ({ trip_id: id(41), member_id: id(member), kind: 'group_member' }));
    await page.goto(tripPath); count = 0;
    await click(page.getByRole('link', { name: '記一筆', exact: true }));
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder('0', { exact: true }).fill('300');
    await dialog.getByPlaceholder('例如：晚餐、油錢').fill(`合成 ${total} 人餐費`);
    await click(dialog.getByRole('radiogroup', { name: '支出分類', exact: true }).getByRole('radio', { name: '餐飲', exact: true }));
    await click(dialog.getByRole('radiogroup', { name: '代墊成員', exact: true }).getByRole('radio', { name: 'FixtureShared', exact: true }));
    if (total === 4) await click(dialog.getByRole('button', { name: 'FixtureAdmin', exact: true }));
    await click(dialog.getByRole('button', { name: '儲存', exact: true }));
    await expect(page.getByRole('heading', { name: `合成 ${total} 人餐費`, exact: true })).toBeVisible();
    expect(mock.tables.trip_expenses.at(-1)?.participants).toHaveLength(3);
    steps[`mealThreeOf${total}`] = count; expect(count).toBe(total === 4 ? 5 : 4);
  }
  await page.goto(`${tripPath}/plan`); await showCandidates(page); count = 0;
  const card = page.getByTestId(`candidate-${id(960)}`);
  await click(card.getByRole('radio', { name: '必去', exact: true }));
  await expect(card.getByRole('radiogroup')).not.toHaveAttribute('aria-busy', 'true');
  await click(card.getByRole('button', { name: '安排至此方案：排入', exact: true }));
  await click(page.getByRole('button', { name: '確認排入', exact: true }));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(mock.tables.trip_itinerary.find(row => row.candidate_id === id(960))).toMatchObject({ day: 1, start_time: null });
  steps.voteAndSchedule = count; expect(count).toBe(3);
  count = 0;
  await click(page.getByTestId(`candidate-${id(961)}`).getByRole('button', { name: '安排至此方案：排入', exact: true }));
  await click(page.getByRole('dialog').getByRole('button', { name: /^Day 2 / }));
  await page.getByLabel('安排時間（可留空）', { exact: true }).fill('13:45');
  await click(page.getByRole('button', { name: '確認排入', exact: true }));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(mock.tables.trip_itinerary.find(row => row.candidate_id === id(961))).toMatchObject({ day: 2, start_time: '13:45' });
  steps.dayTwoSpecificTime = count; expect(count).toBe(3);
  await page.goto(tripPath); count = 0;
  const daily = page.getByRole('region', { name: '實際造訪' });
  await click(daily.getByRole('button', { name: '確認本日造訪', exact: true }));
  await expect(daily).toContainText('已新增 2 筆造訪');
  steps.footprints = count; expect(count).toBe(1);
  count = 0;
  await click(page.getByRole('button', { name: '更多', exact: true }));
  await click(page.getByRole('dialog').getByRole('link', { name: 'AI 匯入', exact: true }));
  await expect(page.getByRole('heading', { name: 'AI 批次匯入', exact: true })).toBeVisible();
  steps.aiImport = count; expect(count).toBe(2);
  writeFileSync(`${directory}/steps.json`, JSON.stringify(steps, null, 2));
  expect(mock.blocked).toEqual([]);
});

phase4aDayTests();
