import { test, expect } from '@playwright/test';
import { readMarker, resumeSession, installPasswordSession, dataSnapshot, logout, shot, localStatus, preventExternalTraffic } from './support';
import { sql } from '../../scripts/local/common.mjs';
import { snapshotFingerprint } from '../../scripts/local/verify-support.mjs';

test('same retained Korea rows survive an independently restarted stack',async({page})=>{
  const m=readMarker();
  // A separate command after down/up is required. Prove postgres restarted after
  // the marker was written; running this immediately after korea must fail.
  const started=sql(localStatus().DB_URL,'select pg_postmaster_start_time();',{readonly:true}).trim();
  expect(new Date(started).getTime()).toBeGreaterThan(new Date(m.finishedAt).getTime());
  const snapshot=dataSnapshot(m.trip);expect(snapshot.trip.name).toBe(m.name);expect(snapshot.trip.manual_lifecycle).toBe(m.state);
  expect(snapshotFingerprint(snapshot)).toBe(m.fingerprint);
  expect(snapshot.plans).toHaveLength(2);expect(snapshot.votes).toHaveLength(2);expect(snapshot.candidates).toHaveLength(1);
  expect(snapshot.candidates[0].title).toBe(m.candidate);expect(snapshot.expenses).toHaveLength(2);expect(snapshot.visits).toHaveLength(1);expect(snapshot.events).toHaveLength(4);
  expect(snapshot.expenses.find((e:{item_name:string})=>e.item_name===m.expense)).toMatchObject({currency:'KRW',amount_minor:12000});
  await preventExternalTraffic(page);await installPasswordSession(page,await resumeSession(m));
  await expect(page.locator(`[data-trip-card="${m.trip}"]`)).toBeVisible();await shot(page,'persistence-trips');
  await page.goto(`/trip/${m.trip}/plan`);await expect(page.getByRole('group',{name:'目前方案',exact:true}).getByRole('button',{pressed:true})).toHaveAccessibleName(/B（正式）/);await shot(page,'persistence-plan');
  await page.goto(`/trip/${m.trip}/wallet`);await expect(page.getByRole('region',{name:'我的票券'})).toContainText(m.ticket);await shot(page,'persistence-ticket');
  await page.goto(`/trip/${m.trip}/expense`);await expect(page.getByRole('heading',{name:m.expense,exact:true})).toBeVisible();await expect(page.getByRole('region',{name:'多幣別結算'})).toContainText('目前帳目已平清');await shot(page,'persistence-expenses');
  await page.goto(`/trip/${m.trip}`);await expect(page.getByRole('region',{name:'實際造訪'})).toContainText('1 處地點 · 1 次造訪');await shot(page,'persistence-footprint');
  await logout(page);await installPasswordSession(page,await resumeSession(m));await page.goto(`/trip/${m.trip}/settings`);await expect(page.getByText('整理中',{exact:true})).toBeVisible();await page.reload();await expect(page.getByText('整理中',{exact:true})).toBeVisible();await shot(page,'persistence-reopen-login');
});
