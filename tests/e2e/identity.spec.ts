import { test, expect } from './mock';
test.describe('MOCK BACKEND — identity and UI visibility', () => {
  for (const member of [20, 21, 22, 23]) {
    test.describe(`member ${member}`, () => {
      test.use({ member });
      test('identity, circle trip filtering, member roster and groups', async ({ page }) => {
        await page.goto('/');
        const alpha = member !== 22, beta = member !== 21;
        await expect(page.getByRole('heading', { name: alpha ? 'Synthetic Taiwan history' : 'Synthetic Korea January', exact: true }).first()).toBeVisible();
        await expect(page.getByRole('region', { name: '我的旅程', exact: true }).getByRole('heading', { name: 'Synthetic Korea January', exact: true })).toHaveCount(beta ? 1 : 0);
        await expect(page.getByRole('region', { name: '我的旅程', exact: true }).getByRole('heading', { name: 'Synthetic Taiwan history', exact: true })).toHaveCount(alpha ? 1 : 0);
        await page.goto('/members');
        await expect(page.getByText(member === 20 ? 'FixtureAdmin' : member === 21 ? 'FixtureAlpha' : member === 22 ? 'FixtureBeta' : 'FixtureShared', { exact: true }).first()).toBeVisible();
        if (member === 21 || member === 22) await expect(page.getByText(member === 21 ? 'FixtureBeta' : 'FixtureAlpha', { exact: true })).toHaveCount(0);
        await page.goto('/groups');
        await expect(page.getByRole('heading', { name: alpha ? 'Synthetic Circle Alpha' : 'Synthetic Circle Beta', exact: true })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Synthetic Circle Alpha', exact: true })).toHaveCount(alpha ? 1 : 0);
        await expect(page.getByRole('heading', { name: 'Synthetic Circle Beta', exact: true })).toHaveCount(beta ? 1 : 0);
      });
    });
  }
  test.describe('logged out', () => {
    test.use({ member: null });
    test('asks for identity and offers login', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByText('請先驗證身分', { exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Synthetic Korea January', exact: true })).toHaveCount(0);
      await page.goto('/login');
      await expect(page.getByRole('button').filter({ has: page.getByRole('status').filter({ hasText: '使用 Google 帳號登入' }) })).toBeVisible();
    });
  });
});
