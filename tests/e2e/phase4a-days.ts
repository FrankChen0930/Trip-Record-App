import { test, expect, id, png } from './mock';
import type { Locator } from '@playwright/test';

async function hit(target: Locator) {
  await target.scrollIntoViewIfNeeded();
  const result = await target.evaluate(el => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { width: r.width, height: r.height, hit: !!top && (top === el || el.contains(top)) };
  });
  expect(result.width).toBeGreaterThanOrEqual(44);
  expect(result.height).toBeGreaterThanOrEqual(44);
  expect(result.hit).toBe(true);
  await target.click();
}

// Shared by the three development projects and the isolated production suite.
export function phase4aDayTests() {
  test.describe('Phase 4A day selection and app home', () => {
    test.use({ phase1: true, member: 21, clockTime: '2026-12-26T16:00:00Z', timezoneId: 'America/Los_Angeles' });
    test.beforeEach(async ({ mock, page }) => {
      Object.assign(mock.tables.trips.find(t => t.id === id(41))!, {
        name: '合成日期核對旅程', start_date: '2026-12-26', end_date: '2027-01-04',
        start_timezone: 'Asia/Taipei', end_timezone: 'Asia/Taipei', lifecycle: 'ongoing', manual_lifecycle: null,
        active_plan_id: id(995), legacy_eligible: false,
      });
      mock.tables.trip_participants = [{ trip_id: id(41), member_id: id(21), kind: 'group_member' }];
      mock.tables.trip_plans = [{ id: id(995), trip_id: id(41), name: '合成正式方案', version: 1 }];
      mock.tables.trip_destination_settings = [];
      mock.tables.trip_itinerary = [
        { id: id(996), trip_id: id(41), plan_id: id(995), day: 1, start_time: '09:00', end_time: '10:00', location: '合成第一天散步', transport_type: '步行', item_type: 'activity', lat: 37.55, lng: 126.97 },
        { id: id(997), trip_id: id(41), plan_id: id(995), day: 2, start_time: '12:00', end_time: '13:00', location: '合成廣藏市場', transport_type: '步行', item_type: 'activity', lat: 37.57, lng: 127.00 },
        { id: id(998), trip_id: id(41), plan_id: id(999), day: 2, start_time: '01:00', location: '合成非正式草稿', transport_type: '步行', item_type: 'activity' },
      ];
      await page.route(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/, route => route.fulfill({ contentType: 'image/png', body: png }));
    });
    const chip = (page: import('@playwright/test').Page, day: number) => page.getByRole('group', { name: '選擇行程日期' }).getByRole('button', { name: new RegExp(`^Day ${day} `) });

    for (const [time, zone, override, day] of [
      ['2026-12-26T15:30Z', 'Asia/Taipei', false, 1],
      ['2026-12-26T16:00Z', 'Asia/Taipei', false, 2],
      ['2026-12-26T15:30Z', 'Asia/Seoul', false, 2],
      ['2026-12-26T15:30Z', 'Asia/Taipei', true, 2],
    ] as const) test(`first entry ${time} ${zone} destination=${override}`, async ({ page, mock }) => {
      await page.clock.setFixedTime(new Date(time));
      Object.assign(mock.tables.trips.find(t => t.id === id(41))!, { start_timezone: zone, end_timezone: zone });
      if (override) mock.tables.trip_destination_settings.push({ trip_id: id(41), day_zero: false, segments: [{ country: 'KR', city: '首爾', timezone: 'Asia/Seoul', start_date: '2026-12-26', end_date: '2027-01-04', lat: 37.57, lng: 127 }] });
      await page.goto(`/trip/${id(41)}`);
      await expect(chip(page, day)).toHaveAttribute('aria-pressed', 'true');
      await expect(chip(page, day)).toContainText('今天');
      await expect(page.locator('.detail-day-summary h2')).toContainText(`Day ${day}`);
      await expect(page.getByRole('article', { name: day === 1 ? /合成第一天散步/ : /合成廣藏市場/ })).toBeVisible();
      const map = page.getByRole('region', { name: '當日路線地圖' });
      await expect(map.getByRole('button', { name: day === 1 ? /合成第一天散步/ : /合成廣藏市場/ })).toBeAttached();
      await expect(map.getByRole('button', { name: day === 1 ? /合成廣藏市場/ : /合成第一天散步/ })).toHaveCount(0);
    });

    test('manual day survives a real refetch while today card keeps today; explicit today and links', async ({ page, mock }) => {
      await page.goto(`/trip/${id(41)}?day=1`);
      await expect(chip(page, 1)).toHaveAttribute('aria-pressed', 'true');
      const today = page.getByTestId('travel-today');
      await expect(today).toContainText('12:00 合成廣藏市場');
      await hit(today.getByRole('button', { name: '看今天', exact: true }));
      await expect(chip(page, 2)).toHaveAttribute('aria-pressed', 'true');
      await hit(chip(page, 1));
      mock.tables.trip_itinerary.find(i => i.id === id(996))!.location = '合成重抓後第一天';
      const response = page.waitForResponse(r => r.url().endsWith('/rpc/app_formal_itinerary') && r.ok());
      await page.clock.runFor(21_000);
      await response;
      await expect(page.getByRole('article', { name: /合成重抓後第一天/ })).toBeVisible();
      await expect(chip(page, 1)).toHaveAttribute('aria-pressed', 'true');
      await expect(today).toContainText('12:00 合成廣藏市場');
      await expect(today).toContainText('行程今天：12/27 · 台北時間');
    });

    test('same official plan and fixed time agree on home and trip; responsive chips stay visible without page jumps', async ({ page }, info) => {
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/');
        const today = page.getByTestId('travel-today');
        await expect(today).toContainText('下一站 12:00 合成廣藏市場');
        await expect(today).not.toContainText('合成非正式草稿');
        await page.screenshot({ path: `test-results/phase4a/home-${width}-${info.project.name}.png`, fullPage: true });
        await today.getByRole('link', { name: '看今天', exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`/trip/${id(41)}\\?day=2$`));
        await expect(chip(page, 2)).toHaveAttribute('aria-pressed', 'true');
        await expect(today).toContainText('12:00 合成廣藏市場');
        await page.screenshot({ path: `test-results/phase4a/trip-${width}-${info.project.name}.png`, fullPage: true });
      }
      for (const width of [360, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        await hit(page.getByRole('button', { name: '新增行程', exact: true }));
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page.getByRole('button', { name: '新增行程', exact: true })).toBeFocused();
        // A far-day link must scroll only the strip during initialization.
        await page.goto(`/trip/${id(41)}?day=10`);
        await expect(chip(page, 10)).toHaveAttribute('aria-pressed', 'true');
        const position = await chip(page, 10).evaluate(el => {
          const r = el.getBoundingClientRect(); const p = el.parentElement!.getBoundingClientRect();
          return { left: r.left >= p.left - 1, right: r.right <= p.right + 1, pageY: window.scrollY };
        });
        expect(position).toEqual({ left: true, right: true, pageY: 0 });
        // Scroll the row above the fixed bottom navigation as a person would.
        await page.getByRole('group', { name: '選擇行程日期' }).evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await hit(chip(page, 10));
        const y = await page.evaluate(() => window.scrollY);
        await hit(chip(page, 9));
        expect(await page.evaluate(() => window.scrollY)).toBe(y);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: `test-results/phase4a/strip-${width}-${info.project.name}.png`, fullPage: true });
      }
    });

    for (const [time, label, mode] of [
      ['2026-12-27T00:00Z', '下一站', 'timed'],
      ['2026-12-27T04:30Z', '進行中', 'timed'],
      ['2026-12-27T06:00Z', '今天的行程已結束', 'timed'],
      ['2026-12-27T06:00Z', '時間待定', 'untimed'],
      ['2026-12-27T06:00Z', '今天還沒排行程', 'empty'],
    ] as const) test.describe(`shared ${label}`, () => {
      // Keep the synthetic session and the browser on the same frozen clock.
      test.use({ clockTime: time });
      test('both pages share the same official stops', async ({ page, mock }) => {
        const stop = mock.tables.trip_itinerary.find(i => i.id === id(997))!;
        stop.start_time = mode === 'untimed' ? null : '12:00';
        stop.day = mode === 'empty' ? 3 : 2;
        for (const path of ['/', `/trip/${id(41)}`]) {
          await page.goto(path);
          await expect(page.getByTestId('travel-today')).toContainText(label);
          await expect(page.getByTestId('travel-today')).not.toContainText('合成非正式草稿');
        }
      });
    });

    for (const time of ['2026-12-20T00:00Z', '2027-01-10T00:00Z']) test.describe(`outside trip ${time}`, () => {
      test.use({ clockTime: time });
      test('retain first-day defaults and valid links', async ({ page }) => {
        await page.goto(`/trip/${id(41)}`);
        await expect(chip(page, 1)).toHaveAttribute('aria-pressed', 'true');
        await page.goto(`/trip/${id(41)}?day=3`);
        await expect(chip(page, 3)).toHaveAttribute('aria-pressed', 'true');
      });
    });

    for (const state of ['loading', 'error'] as const) test(`home ${state} cannot claim an empty day`, async ({ page }) => {
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      await page.route('**/rest/v1/rpc/app_formal_itinerary', async route => {
        if (state === 'loading') { await gate; await route.fallback(); }
        else await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: '合成讀取失敗' }) });
      });
      try {
        await page.goto('/');
        const today = page.getByTestId('travel-today');
        await expect(today.getByRole('link', { name: '查看今日行程' })).toBeVisible();
        await expect(today).not.toContainText('今天還沒排行程');
        if (state === 'loading') {
          await expect(today).toContainText('載入今日行程中');
          release();
          await expect(today).toContainText('12:00 合成廣藏市場');
        } else await expect(today).toContainText('今日行程暫時無法讀取');
      } finally { release(); }
    });
  });
}
