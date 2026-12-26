import { expect, type Page } from '@playwright/test';

export const expenseEntry = (page: Page) => page.locator('button.fab-button:visible, button.expense-head-add:visible');

export async function openExpense(page: Page) {
  const entry = expenseEntry(page);
  await expect(entry).toHaveCount(1);
  await entry.click();
}
