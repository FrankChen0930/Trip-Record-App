import { expect, type Locator, type Page } from '@playwright/test';

export async function openPlanManagement(panel: Locator) {
  const disclosure = panel.locator('details').filter({ has: panel.page().locator('summary', { hasText: '管理方案與清單' }) });
  if (await disclosure.getAttribute('open') === null) {
    await disclosure.locator('summary').click();
  }
}

export async function placeCandidate(page: Page, card: Locator, day?: number) {
  await card.getByRole('button', { name: '安排至此方案：排入', exact: true }).click();
  if (day !== undefined) {
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^Day ${day} `) }).click();
  }
  await page.getByRole('button', { name: '確認排入', exact: true }).click();
}

export async function choosePlan(page: Page, name: string) {
  const tab = page.getByRole('tab', { name, exact: true });
  if (await tab.isVisible()) await tab.click();
  await page.getByRole('button', { name: `選用 ${name}`, exact: true }).click();
  await page.getByRole('button', { name: '確認選用', exact: true }).click();
}

export async function showBoard(page: Page) {
  // Phones show one planning pane at a time; wait for the tabs instead of racing the first render.
  if ((page.viewportSize()?.width ?? 1280) >= 1024) return;
  const tab = page.getByRole('tab', { name: '行程表', exact: true });
  // A load error replaces the panes and their tabs; then there is nothing to switch.
  // Later assertions still check the pane content, so a missing tab cannot pass silently.
  if (await tab.waitFor({ timeout: 5000 }).then(() => true, () => false)) await tab.click();
}

export async function showCandidates(page: Page) {
  // Phones show one planning pane at a time; wait for the tabs instead of racing the first render.
  if ((page.viewportSize()?.width ?? 1280) >= 1024) return;
  const tab = page.getByRole('tab', { name: '候選與投票', exact: true });
  // A load error replaces the panes and their tabs; then there is nothing to switch.
  // Later assertions still check the pane content, so a missing tab cannot pass silently.
  if (await tab.waitFor({ timeout: 5000 }).then(() => true, () => false)) await tab.click();
}

export async function selectPlanDestination(page: Page, value: string) {
  // Closing sheets remain mounted briefly; do not select their outgoing field.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const selector = page.getByLabel('目前目的地', { exact: true });
  if (await selector.isVisible()) {
    await selector.selectOption(value);
    return;
  }
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await page.getByLabel('目前目的地', { exact: true }).selectOption(value);
  await page.getByRole('button', { name: '關閉視窗', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
