import { test, expect, id } from './mock';

/** Shared by the development sweep and isolated production acceptance. */
export function todayMidnightTests() {
  test.describe('Taipei / Seoul midnight boundary', () => {
    test.use({ clockTime: '2026-12-26T15:30:00Z', timezoneId: 'Asia/Seoul' });

    test.beforeEach(async ({ mock }) => {
      Object.assign(mock.tables.trips.find(t => t.id === id(41))!, {
        start_timezone: 'Asia/Taipei', end_timezone: 'Asia/Taipei',
      });
      mock.tables.wallet_items = [];
      mock.tables.wallet_item_holders = [];
      for (const [n, date, tz, title] of [
        [990, '2026-12-26', 'Asia/Taipei', '合成台灣今天票'],
        [991, '2026-12-27', 'Asia/Taipei', '合成台灣明天票'],
        [992, '2026-12-27', 'Asia/Seoul', '合成韓國今天票'],
        [993, '2026-12-26', 'Asia/Seoul', '合成韓國昨天票'],
      ] as const) {
        mock.tables.wallet_items.push({ id: id(n), trip_id: id(41), title, category: 'ticket', use_local: `${date}T14:00`, tz, reservation_status: 'reserved', ticket_status: 'received', payment_status: 'unpaid', version: 1 });
        mock.tables.wallet_item_holders.push({ wallet_item_id: id(n), member_id: id(21) });
      }
    });

    test('midnight keeps trip day in Taipei and tickets on their own local calendars', async ({ page }, info) => {
      await page.goto(`/trip/${id(41)}`);
      const today = page.getByTestId('travel-today');
      await expect(today.getByRole('heading', { name: '今天的行程已結束', exact: true })).toBeVisible();
      await expect(today.getByText('行程今天：12/26 · 台北時間', { exact: true })).toBeVisible();
      const tickets = today.locator('.today-tickets');
      await expect(tickets).toContainText('依各張票券的使用時區判定今天');
      await expect(tickets).toContainText('合成台灣今天票');
      await expect(tickets).toContainText('合成韓國今天票');
      await expect(tickets).not.toContainText('合成台灣明天票');
      await expect(tickets).not.toContainText('合成韓國昨天票');
      if (page.viewportSize()!.width >= 768) {
        const next = await today.locator('.today-next').boundingBox();
        const transport = await today.locator('.today-transport').boundingBox();
        expect(next!.y).toBe(transport!.y);
      }
      await page.screenshot({ path: `test-results/finish/midnight-${info.project.name}.png`, fullPage: true });
      await page.goto('/');
      await expect(today).toContainText('行程今天：12/26 · 台北時間');
      await expect(today).toContainText('合成台灣今天票');
      await expect(today).toContainText('另有 1 張票券');
    });

    test('midnight does not start a Taipei trip or show its next-day Taipei ticket early', async ({ page, mock }) => {
      Object.assign(mock.tables.trips.find(t => t.id === id(41))!, { start_date: '2026-12-27' });
      mock.tables.wallet_items = mock.tables.wallet_items.filter(w => w.id === id(991));
      await page.goto(`/trip/${id(41)}`);
      await expect(page.getByTestId('travel-today')).toHaveCount(0);
      await expect(page.locator('.today-before')).toContainText('1 天後出發');
      await page.goto('/');
      await expect(page.getByTestId('travel-today')).toHaveCount(0);
    });
  });
}
