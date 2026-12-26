import { expenseEntry, openExpense } from '../helpers/expense-entry';
import { mkdirSync } from 'node:fs';
import { test, expect, id } from './mock';
import type { Page } from '@playwright/test';
test.use({ member: 20, phase1: true });
async function screenshot(page: Page, name: string) {
  mkdirSync('docs/screenshots', { recursive: true });
  await page.screenshot({ path: `docs/screenshots/phase1-mgmt-${name}.png`, fullPage: false, animations: 'disabled' });
}
async function create(page: Page, mode = 'quick') {
  await page.goto('/manage?section=invitations');
  await page.getByRole('button', { name: '建立邀請', exact: true }).click();
  await page.getByLabel('驗證模式').selectOption(mode);
  await expect(page.getByLabel('有效天數')).toHaveValue('7');
  await expect(page.getByLabel('人數上限')).toHaveValue(mode === 'email_bound' ? '1' : '10');
  return async () => {
    await page.getByRole('button', { name: '產生邀請連結' }).click();
    const link = page.getByTestId('one-time-link');
    await expect(link).toBeVisible();
    return (await link.innerText()).split('/invite/')[1];
  };
}
test('owner creates quick invite, token shown once; second user previews then accepts; mobile screenshots', async ({ page, mock }) => {
  await page.goto('/members');
  await page.getByRole('link', { name: '管理中心', exact: true }).click();
  await expect(page.getByRole('heading', { name: '管理中心', exact: true })).toBeVisible();
  await screenshot(page, 'hub');
  await page.getByRole('link', { name: '成員管理', exact: true }).click();
  await expect(page.getByText('未綁定', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '刪除', exact: true })).toHaveCount(0);
  await screenshot(page, 'members');
  const finish = await create(page);
  await screenshot(page, 'invitation-create');
  const token = await finish();
  const created = mock.writes.find(w => w.table === 'app_create_invitation')!.body as Record<string, unknown>;
  expect(created.p_mode).toBe('quick'); expect(created.p_max_uses).toBe(10);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: '複製連結', exact: true }).click();
  await expect(page.getByText('已複製', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`/invite/${token}`);
  await page.getByRole('button', { name: '我已保存，隱藏連結' }).click();
  await expect(page.getByTestId('one-time-link')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('one-time-link')).toHaveCount(0);
  await mock.switchActor(99);
  await page.goto(`/invite/${token}`);
  await expect(page.getByText('預覽不占用名額。', { exact: true })).toBeVisible();
  expect(mock.writes.filter(w => w.table === 'app_accept_invitation')).toHaveLength(0);
  await screenshot(page, 'invite-landing');
  await page.getByRole('button', { name: '接受邀請', exact: true }).click();
  await expect(page.getByRole('heading', { name: '已加入', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '前往成員名冊' }).click();
  await expect(page.getByText('合成新旅伴', { exact: true }).first()).toBeVisible();
  await mock.switchActor(20);
  await page.goto('/manage?section=members');
  await expect(page.getByRole('heading', { name: '合成新旅伴', exact: true })).toBeVisible();
  expect(mock.blocked).toEqual([]);
  expect(mock.writes.filter(w => w.table === 'app_claim_member_by_verified_email')).toHaveLength(0);
});
test('review mode pending then approved with per-item result', async ({ page, mock }) => {
  const token = await (await create(page, 'review'))();
  await mock.switchActor(99);
  await page.goto(`/invite/${token}`);
  await page.getByRole('button', { name: '送出加入申請' }).click();
  await expect(page.getByRole('heading', { name: '申請已送出，待審核' })).toBeVisible();
  expect(mock.tables.trip_members.some(m => m.user_id === id(99))).toBe(false);
  await mock.switchActor(20);
  await page.goto('/manage?section=pending');
  await expect(page.getByText('合成申請者', { exact: true })).toBeVisible();
  await screenshot(page, 'pending-approvals');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: '批次批准（1）' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '確認', exact: true }).click();
  await expect(page.getByText('逐筆處理結果', { exact: true })).toBeVisible();
  expect(mock.tables.trip_members.some(m => m.user_id === id(99))).toBe(true);
  await expect(page.getByText('目前沒有待審核申請。')).toBeVisible();
});
test('group admin sees own group only, ordinary member no management entry', async ({ page, mock }) => {
  await page.goto('/members');
  await mock.switchActor(21);
  await page.goto('/manage?section=groups');
  await expect(page.getByRole('heading', { name: 'Synthetic Circle Alpha', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Synthetic Circle Beta', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '任命管理員' })).toHaveCount(0);
  await mock.switchActor(22);
  await page.goto('/members');
  await expect(page.getByRole('heading', { name: 'FixtureBeta', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '管理中心', exact: true })).toHaveCount(0);
  await page.goto('/manage');
  await expect(page.getByText('你沒有管理權限。')).toBeVisible();
  await expect(page.getByRole('link', { name: '邀請管理' })).toHaveCount(0);
});
test('trip organizer manages participants and confirms historical visibility warning', async ({ page, mock }) => {
  await page.goto('/members');
  await mock.switchActor(21);
  await page.goto(`/trip/${id(40)}/settings`);
  await expect(page.getByRole('heading', { name: '旅程參與者' })).toBeVisible();
  await page.getByLabel('同朋友圈成員').selectOption(id(24));
  await page.getByRole('button', { name: '加入同行者', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '確認', exact: true }).click();
  await expect(page.getByRole('heading', { name: '合成歷史旅伴', exact: true })).toBeVisible();
  await page.getByLabel('旅程可見性').selectOption('group_shared');
  await expect(page.getByRole('dialog')).toContainText('後加入朋友圈的人');
  await page.getByRole('dialog').getByRole('button', { name: '確認', exact: true }).click();
  await expect(page.getByLabel('旅程可見性')).toHaveValue('group_shared');
  await mock.switchActor(20);
  await page.reload();
  await expect(page.getByText('僅旅程主辦人可以管理同行名單與公開範圍。')).toBeVisible();
});
test('permission failures shown as errors and retry is available', async ({ page }) => {
  await page.route('**/rest/v1/rpc/app_list_invitations', r => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: 'INVITE_FORBIDDEN' }) }));
  await page.goto('/manage?section=invitations');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('載入失敗或沒有權限');
  await expect(page.getByText('尚未建立邀請。')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '重試', exact: true })).toBeVisible();
});
test('non-participant visiting trip settings resolves role before denying all controls', async ({ page, mock }) => {
  // Active member of another circle, with no participation in this trip.
  await page.goto('/members');
  await mock.switchActor(22);
  expect(mock.tables.trip_participants.some(p => p.trip_id === id(40) && p.member_id === id(22))).toBe(false);
  let resolveRole!: () => void;
  const released = new Promise<void>(resolve => { resolveRole = resolve; });
  const protectedReads: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path === '/rest/v1/trips' || path === '/rest/v1/rpc/app_list_trip_participants') protectedReads.push(path);
  });
  await page.route('**/rest/v1/rpc/app_trip_role', async route => {
    expect(route.request().postDataJSON()).toEqual({ p_trip: id(40) });
    await released;
    await route.fallback();
  });
  await page.goto(`/trip/${id(40)}/settings`);
  await expect(page.getByRole('main').getByRole('status')).toBeVisible();
  await expect(page.getByLabel('旅程可見性')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '旅程參與者' })).toHaveCount(0);
  resolveRole();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('僅旅程主辦人可以管理同行名單與公開範圍。');
  await expect(page.getByRole('button', { name: '加入同行者', exact: true })).toHaveCount(0);
  await expect(page.getByLabel('旅程可見性')).toHaveCount(0);
  expect(protectedReads).toEqual([]);
  expect(mock.writes.filter(w => w.table === 'app_trip_role')).toHaveLength(1);
});
for (const reason of ['INVITE_EXPIRED', 'INVITE_REVOKED', 'INVITE_FULL', 'WRONG_EMAIL']) test(`safe invite error ${reason}`, async ({ page }) => {
  const messages = { INVITE_EXPIRED: '邀請已過期', INVITE_REVOKED: '此邀請已撤銷', INVITE_FULL: '邀請名額已滿', WRONG_EMAIL: '請使用邀請指定的 Google 帳號' };
  // SQL preview reports remaining capacity; email is checked only at acceptance.
  await page.route('**/rest/v1/rpc/app_preview_invitation', r => r.fulfill({
    status: ['INVITE_FULL', 'WRONG_EMAIL'].includes(reason) ? 200 : 400,
    contentType: 'application/json',
    body: JSON.stringify(['INVITE_FULL', 'WRONG_EMAIL'].includes(reason)
      ? { targetType: 'group', mode: reason === 'WRONG_EMAIL' ? 'email_bound' : 'quick', expiresAt: '2099-01-01T00:00:00Z', available: reason !== 'INVITE_FULL' }
      : { code: 'P0001', message: reason }),
  }));
  if (reason === 'WRONG_EMAIL') await page.route('**/rest/v1/rpc/app_accept_invitation', r => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: reason }) }));
  await page.goto('/invite/synthetic-invalid');
  if (reason === 'WRONG_EMAIL') await page.getByRole('button', { name: '接受邀請', exact: true }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText(messages[reason as keyof typeof messages]);
  await expect(page.getByRole('button', { name: '接受邀請', exact: true })).toHaveCount(reason === 'WRONG_EMAIL' ? 1 : 0);
});
for (const theme of ['sky', 'postcard', 'aurora']) test(`management respects theme ${theme}`, async ({ page }) => {
  await page.addInitScript(theme => localStorage.setItem('app-theme', theme), theme);
  await page.goto('/manage');
  await expect(page.locator('html')).toHaveAttribute('data-app-theme', theme);
  await expect(page.getByRole('link', { name: '邀請管理' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await screenshot(page, `hub-${theme}`);
});
test.describe('anonymous invitation', () => {
  test.use({ member: null });
  test('generic info only, login never auto accepts or exposes membership', async ({ page, mock }) => {
    await page.goto('/invite/synthetic-unread');
    await expect(page.getByRole('button', { name: '使用 Google 帳號登入', exact: true })).toBeVisible();
    expect(mock.writes.filter(w => ['app_preview_invitation', 'app_accept_invitation'].includes(w.table))).toHaveLength(0);
    await expect(page.getByRole('link', { name: '管理中心', exact: true })).toHaveCount(0);
  });
});

test('batch approvals keep per-item failures visible', async ({ page, mock }) => {
  const token = await (await create(page, 'review'))();
  await mock.switchActor(99);
  await page.goto(`/invite/${token}`);
  await page.getByRole('button', { name: '送出加入申請' }).click();
  await expect(page.getByRole('heading', { name: '申請已送出，待審核' })).toBeVisible();
  await mock.switchActor(20);
  await page.goto('/manage?section=pending');
  await page.getByRole('checkbox').check();
  await page.route('**/rest/v1/rpc/app_batch_approve_applications', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: route.request().postDataJSON().p_ids[0], ok: false, error: 'INVITE_FULL' }]) }));
  await page.getByRole('button', { name: '批次批准（1）' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '確認', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('邀請名額已滿');
  await expect(page.getByText('合成申請者', { exact: true })).toBeVisible();
});

test('email-bound acceptance rejects wrong email, revoke blocks subsequent preview', async ({ page, mock }) => {
  const finish = await create(page, 'email_bound');
  await page.getByLabel('指定信箱', { exact: true }).fill('other@example.test');
  const token = await finish();
  await mock.switchActor(99);
  await page.goto(`/invite/${token}`);
  await page.getByRole('button', { name: '接受邀請', exact: true }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('請使用邀請指定的 Google 帳號');
  expect(mock.tables.trip_members.some(m => m.user_id === id(99))).toBe(false);
  await mock.switchActor(20);
  await page.goto('/manage?section=invitations');
  await page.getByRole('button', { name: '撤銷邀請', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '確認', exact: true }).click();
  await expect(page.getByText('已撤銷', { exact: true })).toBeVisible();
  await page.goto(`/invite/${token}`);
  await expect(page.getByRole('main').getByRole('alert')).toContainText('此邀請已撤銷');
});

for (const kind of ['cross_group', 'one_off']) test(`Batch 1: ${kind} companion sees home trip, enters and retains unbound split member`, async ({ page, mock }) => {
  const trip = mock.tables.trips.find(t => t.id === id(40))!;
  trip.visibility = 'private';
  mock.tables.trip_participants.push({ trip_id: id(40), member_id: id(22), kind }, { trip_id: id(40), member_id: id(24), kind: 'unbound' });
  if (kind === 'one_off') mock.tables.group_members = mock.tables.group_members.filter(g => g.member_id !== id(22));
  await page.goto('/members');
  await mock.switchActor(22);
  await page.goto('/');
  await expect(page.locator(`[data-trip-card="${id(40)}"]`)).toContainText(String(trip.name));
  await page.locator(`[data-trip-card="${id(40)}"] a`).click();
  await expect(page.getByRole('heading', { name: String(trip.name), exact: true })).toBeVisible();
  await expect(page.getByText('無法存取旅程', { exact: true })).toHaveCount(0);
  await page.goto(`/trip/${id(40)}/expense`);
  await openExpense(page);
  await expect(page.locator('.modal-content').getByRole('button', { name: '合成歷史旅伴', exact: true })).toBeVisible();
  await page.reload();
  await expect(expenseEntry(page)).toBeVisible();
  await expect(page.getByText('無法存取旅程', { exact: true })).toHaveCount(0);
  expect(mock.blocked).toEqual([]);
});

test('Batch 1: spectator gets shared projection on any child route; limited summary and outsider denial', async ({ page, mock }) => {
  const trip = mock.tables.trips.find(t => t.id === id(40))!;
  trip.visibility = 'group_shared';
  const item = mock.tables.trip_itinerary.find(i => i.trip_id === id(40))!;
  item.phase1_shared = true;
  item.note = '合成秘密註記不可外流';
  await page.goto('/'); // Owner is a group spectator; ownership gives no participant bypass.
  const card = page.locator(`[data-trip-card="${id(40)}"]`);
  await expect(card).toBeVisible();
  await expect(card.getByRole('button')).toHaveCount(0);
  const privateReads: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (['trip_expenses', 'flight_segments', 'lodging_stays', 'app_list_trip_participants'].some(t => path.endsWith(`/${t}`))) privateReads.push(path);
  });
  await page.goto(`/trip/${id(40)}/expense`);
  await expect(page.getByText('群組分享・僅供瀏覽')).toBeVisible();
  await expect(page.getByRole('heading', { name: '分享行程', exact: true })).toBeVisible();
  await expect(page.getByText(String(item.location), { exact: false })).toBeVisible();
  await expect(page.getByText('合成秘密註記不可外流')).toHaveCount(0);
  expect(privateReads).toEqual([]);
  trip.visibility = 'limited';
  await page.reload();
  await expect(page.getByText('群組分享・僅供瀏覽')).toBeVisible();
  await expect(page.getByRole('heading', { name: '分享行程', exact: true })).toHaveCount(0);
  await mock.switchActor(22);
  await page.goto('/');
  await expect(page.locator(`[data-trip-card="${id(40)}"]`)).toHaveCount(0);
  await page.goto(`/trip/${id(40)}`);
  await expect(page.getByRole('heading', { name: '無法存取旅程', exact: true })).toBeVisible();
  expect(mock.blocked).toEqual([]);
});

test('R12: stale trip settings show Traditional Chinese conflict and preserve newer visibility', async ({ page, mock }) => {
  await page.goto('/members');
  await mock.switchActor(21);
  await page.goto(`/trip/${id(40)}/settings`);
  await expect(page.getByLabel('旅程可見性')).toHaveValue('limited');
  const trip = mock.tables.trips.find(t => t.id === id(40))!;
  const expectedVersion = trip.version;
  trip.version = Number(trip.version) + 1;
  trip.visibility = 'private';
  await page.getByLabel('旅程可見性').selectOption('group_shared');
  await page.getByRole('dialog').getByRole('button', { name: '確認', exact: true }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('旅程已被其他人更新，請重新整理後再試。');
  expect(trip.visibility).toBe('private');
  expect(mock.writes.find(w => w.table === 'app_set_trip_visibility')?.body).toMatchObject({ p_expected_version: expectedVersion });
  expect(mock.blocked).toEqual([]);
});
