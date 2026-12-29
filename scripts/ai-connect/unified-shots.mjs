import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import {storageKey} from '../local/verify-support.mjs';
export async function unifiedScreenshots({s,owner,a,origin,tripId,legacy,tidyTrip,consentQuery,proposal}){
 const browser=await chromium.launch({headless:true}),errors=[];
 const directory='docs/launch/shots/unified';mkdirSync(directory,{recursive:true});
 try{
  for(const viewport of [{width:390,height:844},{width:1280,height:800}]){
   const context=await browser.newContext({viewport,reducedMotion:'reduce'});
   // Real Supabase sessions, in memory only. No fake routes or response fixtures.
   await context.addInitScript(({key,session})=>{localStorage.setItem(key,JSON.stringify(session));localStorage.setItem('app-theme','sky');},{key:storageKey(s.API_URL),session:owner.session});
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',route=>{const u=new URL(route.request().url());return [origin,s.API_URL].includes(u.origin)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();});
   const shot=async(name,fullPage=true)=>{
    await page.evaluate(()=>document.fonts.ready);
    const text=await page.locator('body').innerText();assert.doesNotMatch(text,/PRIVATE_|eyJ[A-Za-z0-9_-]{20}|postgresql:\/\//);
    await page.screenshot({path:`${directory}/${name}-${viewport.width}x${viewport.height}.png`,fullPage,animations:'disabled'});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' horizontal overflow');
   };
   await page.goto(origin+'/oauth/authorize?'+consentQuery);await expect(page.getByRole('button',{name:'連接旅行紀錄',exact:true})).toBeEnabled({timeout:60000});
   await expect(page.getByLabel('允許 AI 直接執行可復原的修改')).toBeChecked();await expect(page.locator('details')).not.toHaveAttribute('open','');await shot('owner-consent-collapsed');
   await page.getByText('進階設定',{exact:true}).click();await page.getByRole('radio',{name:'僅指定旅程',exact:true}).check();await expect(page.getByRole('button',{name:'連接旅行紀錄',exact:true})).toBeDisabled();await expect(page.getByRole('status').filter({hasText:'請選擇至少一趟旅程'})).toBeVisible();await shot('owner-consent-advanced-disabled');
   await page.goto(origin+'/settings/connections');await expect(page.getByText('合成 Claude',{exact:true})).toBeVisible({timeout:60000});await shot('owner-connections');
   await page.goto(origin+'/trip/'+tripId);await expect(page.getByRole('heading',{name:'一起安排這趟旅程'})).toBeVisible({timeout:60000});await expect(page.locator('section[aria-label="共同行程"]').getByRole('heading',{name:'合成首爾旅店',exact:true})).toBeVisible();await expect(page.locator('section[aria-label="共同行程"]').getByText('負責人：合成旅伴乙',{exact:true})).toBeVisible();await shot('owner-shared-flight-lodging');await page.locator('section[aria-label="共同行程"]').evaluate(el=>el.scrollIntoView({block:'start'}));await shot('owner-shared-planner-flight-focus',false);await page.locator('section[aria-label="共同行程"]').getByRole('heading',{name:'合成首爾旅店',exact:true}).evaluate(el=>el.closest('.mates-card').scrollIntoView({block:'start'}));await shot('owner-shared-lodging-focus',false);
   await page.goto(origin+'/trip/'+legacy);await expect(page.getByRole('heading',{name:'一起安排這趟旅程'})).toBeVisible({timeout:60000});await expect(page.locator('section[aria-label="共同行程"]').getByRole('heading',{name:'合成舊旅店',exact:true})).toBeVisible();await shot('owner-legacy-trip');await page.locator('section[aria-label="共同行程"]').evaluate(el=>el.scrollIntoView({block:'start'}));await shot('owner-legacy-summary-focus',false);
   await page.goto(origin+'/trip/'+tidyTrip);await expect(page.getByRole('button',{name:'整理既有航班與住宿',exact:true})).toBeVisible({timeout:60000});await page.getByRole('button',{name:'整理既有航班與住宿',exact:true}).click();await expect(page.getByRole('dialog').getByText('合成歷史旅店',{exact:true})).toBeVisible();await expect(page.getByRole('dialog')).toHaveClass(/modal-content-visible/);await shot('owner-tidy-preview',false);await page.getByRole('button',{name:'取消',exact:true}).click();
   await page.goto(origin+`/trip/${tripId}/ai-confirm/${proposal}`);await expect(page.getByText('新增支出：合成待確認晚餐',{exact:true})).toBeVisible({timeout:60000});await expect(page.getByRole('button',{name:'確認並執行',exact:true})).toBeDisabled();await shot('owner-tier3-confirm');
   await context.close();
   const mate=await browser.newContext({viewport,reducedMotion:'reduce'});await mate.addInitScript(({key,session})=>{localStorage.setItem(key,JSON.stringify(session));localStorage.setItem('app-theme','sky');},{key:storageKey(s.API_URL),session:a.session});await mate.route('**/*',route=>[origin,s.API_URL].includes(new URL(route.request().url()).origin)?route.continue():route.abort());const friend=await mate.newPage();friend.on('pageerror',e=>errors.push(e.message));await friend.goto(origin+'/trip/'+tripId);await expect(friend.getByRole('heading',{name:'一起安排這趟旅程'})).toBeVisible({timeout:60000});assert.ok(await friend.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await friend.screenshot({path:`${directory}/friend-a-shared-${viewport.width}x${viewport.height}.png`,fullPage:true});await mate.close();
  }
  assert.deepEqual(errors,[],'browser runtime errors');
 }finally{await browser.close();}
}
