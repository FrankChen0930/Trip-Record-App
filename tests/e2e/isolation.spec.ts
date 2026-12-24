import { test, expect, id } from './mock';
test.describe('MOCK BACKEND — authorization expectations, never a real security test', () => {
  test.use({ member: 21 });
  test('Known Issue P0-1 — direct circle-B URL should deny circle-A member', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('region', { name: '我的旅程', exact: true }).getByRole('heading', { name: 'Synthetic Taiwan history', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Synthetic Korea January', exact: true })).toHaveCount(0);
    await page.goto(`/trip/${id(41)}`);
    await expect(page.getByRole('heading', { name: 'Synthetic Korea January', exact: true })).toBeVisible();
    test.fail(true, 'Known Issue P0-1: docs/testing/TESTING_GUIDE.md — no route authorization, RLS off (mock only)');
    await expect(page.getByRole('heading', { name: 'Synthetic Korea January', exact: true })).toHaveCount(0);
  });
  test('Known Issue P0-1 — mock API should deny anonymous cross-circle reads', async ({ page }) => {
    await page.goto('/');
    const response = await page.evaluate(async tripId => {
      const res = await fetch(`http://127.0.0.1:54321/rest/v1/trips?id=eq.${tripId}`, { headers: { apikey: 'local-placeholder-not-a-real-key' } });
      return { status: res.status, rows: await res.json() };
    }, id(41));
    expect(response.rows).toEqual([expect.objectContaining({ id: id(41) })]);
    test.fail(true, 'Known Issue P0-1: docs/testing/TESTING_GUIDE.md — mock models RLS-off data access, not actual policy verification');
    expect(response.rows, 'Unauthorized API must not return circle-B data').toEqual([]);
  });
  test('network guard aborts external fetch and keeps local seed deterministic', async ({ page, mock }) => {
    await page.goto('/');
    const denied = await page.evaluate(() => fetch('https://example.test/must-never-connect').then(() => false, () => true));
    expect(denied).toBe(true);
    expect(mock.blocked).toContain('https://example.test/must-never-connect');
    expect(mock.tables.trips).toHaveLength(3);
  });
});
