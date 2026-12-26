import { openPlanManagement, showCandidates } from '../helpers/plan-controls';
import { test, expect, id } from './mock';
import type { Page } from '@playwright/test';

// Redesign interaction rules: votes are optimistic, a burst of taps sends one write,
// a failed write rolls back with a visible message. Synthetic mock backend only.
// phase1 seeds the mock data; the app also needs the membership-enabled snapshot.
// Keep the project's desktop/phone device settings while using that server.
test.use({ phase1: true, member: 21, baseURL: `http://127.0.0.1:${process.env.TRIP_E2E_PHASE1_PORT}` });

async function candidate(page: Page, mock: { tables: Record<string, Record<string, unknown>[]> }) {
  const trip = mock.tables.trips.find(t => t.id === id(41))!;
  Object.assign(trip, { legacy_eligible: false, lifecycle: 'planning', active_plan_id: null });
  mock.tables.trip_participants.push({ trip_id: trip.id, member_id: id(21), kind: 'group_member' }, { trip_id: trip.id, member_id: id(22), kind: 'cross_group' });
  mock.tables.trip_bucket_list = [];
  await page.goto(`/trip/${trip.id}/plan`);
  await showCandidates(page);
  const panel = page.getByRole('region', { name: '候選與方案' });
  await openPlanManagement(panel);
  await panel.getByLabel('新方案名稱').fill('A');
  await panel.getByRole('button', { name: '建立方案', exact: true }).click();
  await panel.getByRole('button', { name: '新增候選', exact: true }).click();
  await page.getByLabel('候選名稱', { exact: true }).fill('合成連點測試');
  await page.getByRole('button', { name: '儲存候選', exact: true }).click();
  const card = panel.getByTestId(/^candidate-/);
  await expect(card).toContainText('合成連點測試');
  return { card, votes: card.getByRole('radiogroup', { name: '合成連點測試 我的意見' }) };
}
const isVote = (body: string | null) => !!body && body.includes('"p_action":"vote"');

test('a burst of taps on a vote sends one write and shows the choice before the server answers', async ({ page, mock }) => {
  const { card, votes } = await candidate(page, mock);
  let sent = 0;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/rest/v1/rpc/app_pretrip_write', async route => {
    if (isVote(route.request().postData())) { sent++; await held; }
    await route.fallback();
  });
  const must = votes.getByRole('radio', { name: '必去', exact: true });
  // Three real DOM clicks in one task, faster than React can re-render the disabled state.
  await must.evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
  await expect(must).toHaveAttribute('aria-checked', 'true');
  await expect(card).toContainText('已投 1／2');
  release();
  await expect(votes).not.toHaveAttribute('aria-busy', 'true');
  await expect(must).toHaveAttribute('aria-checked', 'true');
  expect(sent).toBe(1);
});

test('a failed vote rolls back to the previous choice and says so', async ({ page, mock }) => {
  const { card, votes } = await candidate(page, mock);
  const fail = async (route: import('@playwright/test').Route) => {
    if (isVote(route.request().postData())) await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Synthetic vote failure' }) });
    else await route.fallback();
  };
  await page.route('**/rest/v1/rpc/app_pretrip_write', fail);
  const must = votes.getByRole('radio', { name: '必去', exact: true });
  await must.click();
  await expect(card).toContainText('投票失敗，已恢復原本意見，請重試。');
  await expect(must).toHaveAttribute('aria-checked', 'false');
  await expect(card).toContainText('已投 0／2');
  await page.unroute('**/rest/v1/rpc/app_pretrip_write', fail);
  await must.click();
  await expect(must).toHaveAttribute('aria-checked', 'true');
  await expect(card).toContainText('已投 1／2');
  await expect(card.getByRole('alert')).toHaveCount(0);
});
