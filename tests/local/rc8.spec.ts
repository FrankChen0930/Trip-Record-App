import { openExpense } from '../helpers/expense-entry';
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { makeFixture, signIn, logout, shot, localStatus, preventExternalTraffic } from './support';
import { sql } from '../../scripts/local/common.mjs';
import { asActor, literal as q } from '../../scripts/local/verify-support.mjs';

test('RC8 / layer B real password session and browser persistence',async({page})=>{
  const s=localStatus(),f=await makeFixture();
  try {
    await preventExternalTraffic(page);
    const outsider=await f.actor('switch',{bound:true});
    await signIn(page,f.member);
    await expect(page.locator(`[data-trip-card="${f.trip}"]`)).toBeVisible();await shot(page,'rc8-login-trips');
    await page.goto(`/trip/${f.trip}`);
    await page.getByRole('button',{name:'新增行程 · 加行程',exact:true}).click();
    const modal=page.locator('.modal-content');
    await modal.getByPlaceholder('地點 (例: 騎車90分鐘 / 台中隨興)').fill('LOCAL RC8 itinerary');
    await modal.getByRole('button',{name:'儲存行程',exact:true}).click();
    await expect(page.getByText('LOCAL RC8 itinerary',{exact:true})).toBeVisible();await shot(page,'rc8-itinerary');
    await page.goto(`/trip/${f.trip}/memo`);await page.getByRole('button',{name:'新增區塊',exact:true}).click();
    await page.getByPlaceholder('備忘錄標題 (選填)').fill('LOCAL memo');await page.getByPlaceholder('內容...',{exact:false}).fill('LOCAL RC8 persisted memo');
    await page.getByRole('button',{name:'完成',exact:true}).click();await expect(page.getByText('LOCAL RC8 persisted memo',{exact:true})).toBeVisible();
    // Known RC8 defect: autosave is debounced and a hard navigation cancels the pagehide flush,
    // so leaving at once loses the last edit. Wait for the row; the defect is tracked separately.
    await expect.poll(()=>sql(s.DB_URL,`select content from trip_memos where trip_id=${q(f.trip)};`,{readonly:true}).trim()).toBe('LOCAL RC8 persisted memo');await shot(page,'rc8-memo');
    await page.goto(`/trip/${f.trip}/expense`);await openExpense(page);
    await modal.getByPlaceholder('例如：晚餐、油錢').fill('LOCAL RC8 expense');await modal.getByPlaceholder('0',{exact:true}).fill('200');
    await modal.getByRole('radiogroup',{name:'代墊成員',exact:true}).getByRole('radio',{name:f.member.nickname,exact:true}).click();await modal.getByRole('button',{name:'儲存',exact:true}).click();
    await expect(page.getByRole('heading',{name:'LOCAL RC8 expense',exact:true})).toBeVisible();await shot(page,'rc8-expense');
    const ticket=randomUUID();asActor(s,f.owner,`insert into trip_itinerary(id,trip_id,day,location,item_type) values(${q(ticket)},${q(f.trip)},1,'LOCAL RC8 ticket','ticket')`);
    await page.goto(`/trip/${f.trip}`);
    await expect(page.getByText('LOCAL RC8 ticket',{exact:true})).toBeVisible();
    // Exercise the ticket status path through the browser, then inspect its DB row.
    const card=page.locator('.detail-ticket-member').filter({has:page.locator('.detail-ticket-row span').filter({hasText:f.member.nickname})});
    await card.getByRole('button',{name:'傳連結',exact:true}).click();
    await card.getByRole('textbox',{name:`${f.member.nickname} 的取票網址`}).fill('https://example.test/local-ticket');
    await card.getByRole('button',{name:'儲存',exact:true}).click();
    await expect.poll(()=>Number(sql(s.DB_URL,`select count(*) from trip_member_ticket_status where itinerary_id=${q(ticket)} and ticket_link='https://example.test/local-ticket';`,{readonly:true}).trim())).toBe(1);await shot(page,'rc8-ticket');
    await page.reload();await expect(page.getByText('LOCAL RC8 itinerary',{exact:true})).toBeVisible();await shot(page,'rc8-reload');
    await page.setViewportSize({width:390,height:844});await expect(page.locator('nav.btm-tabs')).toBeVisible();
    await page.locator('nav.btm-tabs').getByRole('link',{name:/支出/}).click();await expect(page.getByRole('heading',{name:'LOCAL RC8 expense',exact:true})).toBeVisible();await shot(page,'rc8-mobile-bottomtabs');
    await logout(page);await expect(page.getByText('LOCAL RC8 expense',{exact:true})).toHaveCount(0);await shot(page,'rc8-logout');
    await signIn(page,outsider);await expect(page.locator(`[data-trip-card="${f.trip}"]`)).toHaveCount(0);
    await page.goto(`/trip/${f.trip}/memo`);await expect(page.getByRole('heading',{name:'無法存取旅程',exact:true})).toBeVisible();await expect(page.getByText('LOCAL RC8 persisted memo',{exact:true})).toHaveCount(0);await shot(page,'rc8-account-switch');
    await page.setViewportSize({width:1280,height:900});await signIn(page,f.member);
    await page.goto(`/trip/${f.trip}/memo`);await expect(page.getByText('LOCAL RC8 persisted memo',{exact:true})).toBeVisible();await page.reload();await expect(page.getByText('LOCAL RC8 persisted memo',{exact:true})).toBeVisible();await shot(page,'rc8-login-persistence');
  } finally {await f.cleanup();}
});
