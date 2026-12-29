/** Tidy integration acceptance against persistent synthetic u only. */
import assert from 'node:assert/strict';
import { chromium, expect as pwExpect } from '@playwright/test';
import { guard, status, instance, sql } from './common.mjs';
import { readCredentials } from './seed-data.mjs';
import { tripA } from './uiux-seed.mjs';
const expect=pwExpect.configure({timeout:45000});
guard();const s=status('u'),origin='http://localhost:3300';
const credentials=readCredentials('u',instance('u').directory);
const count=()=>Number(sql(s.DB_URL,`select count(*) from app_mates.items where trip_id='${tripA}'`,{readonly:true}));
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
const errors=[],calls=[];let page,step='login';
try {
 await context.route('**/*',route=>{const u=new URL(route.request().url());return [origin,s.API_URL].includes(u.origin)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();});
 await context.addInitScript(()=>localStorage.setItem('app-theme','sky'));
 page=await context.newPage();page.setDefaultTimeout(45000);page.setDefaultNavigationTimeout(60000);page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(r.url().endsWith('/rpc/app_mates_tidy'))calls.push(r.postDataJSON());});
 await page.goto(origin+'/login');
 await page.getByLabel('合成帳號信箱').fill(credentials.accounts[0]);await page.getByLabel('本次本機密碼').fill(credentials.password);await page.getByRole('button',{name:'本機登入',exact:true}).click();
 await page.getByRole('link',{name:'進入首頁',exact:true}).click();
 await page.goto(origin+`/trip/${tripA}/wallet`);
 const entry=page.getByRole('button',{name:'整理既有航班與住宿（3 筆）',exact:true});
 console.log('CHECK preview');step='preview';await entry.click();await expect(page.getByRole('dialog').getByText(/以下 3 筆公開資訊/)).toBeVisible();assert.equal(count(),0);
 await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);assert.equal(count(),0);assert.equal(calls.length,0);
 console.log('CHECK confirm');step='confirm';await entry.click();await page.getByRole('dialog').getByRole('button',{name:'確認整理全部摘要',exact:true}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByRole('status').filter({hasText:'已整理 2 班航班、1 間住宿'})).toBeVisible();assert.equal(count(),3);
 await expect(entry).toHaveCount(0);assert.equal(calls.length,1);assert.deepEqual(Object.keys(calls[0].p_preview),['token']);assert.match(calls[0].p_preview.token,/^[a-f0-9]{64}$/);
 console.log('CHECK reload');step='reload';await page.reload();await expect(page.locator('.mates-card')).toHaveCount(3);assert.equal(count(),3);await expect(entry).toHaveCount(0);
 console.log('CHECK claim');step='claim';const assignee=page.getByRole('combobox',{name:'ZZ101 負責人',exact:true});await expect(assignee).toHaveValue('');await assignee.selectOption({label:'合成旅主（我）'});
 await page.getByRole('dialog').getByRole('button',{name:'確認更新',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(assignee).not.toHaveValue('');
 console.log('CHECK undo');step='undo';await page.getByRole('link',{name:'返回旅程',exact:true}).click();await page.getByRole('button',{name:'更多',exact:true}).click();await page.getByRole('dialog').getByRole('link',{name:'操作紀錄',exact:true}).click();await expect(page).toHaveURL(origin+`/trip/${tripA}/activity`);
 await page.getByRole('button',{name:'復原我的變更',exact:true}).first().click();await page.getByRole('dialog').getByRole('button',{name:'確認更新',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.goto(origin+`/trip/${tripA}/wallet`);await expect(assignee).toHaveValue('');assert.equal(count(),3);assert.deepEqual(errors,[]);
 console.log('PASS UIUX_TIDY preview=3 cancel=0 confirm=3 message="已整理 2 班航班、1 間住宿" entry=hidden reload=3 token=v2 claim=assigned more/activity/undo=unassigned errors=0');
} catch(e) {await page?.screenshot({path:'/tmp/uiux-tidy-failure.png'});console.error('FAIL UIUX_TIDY '+step);throw e;} finally {await context.close();await browser.close();}
