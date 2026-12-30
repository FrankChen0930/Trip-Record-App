import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import {storageKey} from '../local/verify-support.mjs';
export async function unifiedScreenshots({s,owner,a,origin,tripId,legacy,tidyTrip,consentQuery,proposal}){
 const browser=await chromium.launch({headless:true}),errors=[];
 // Full-page evidence lays the fixed tabs out at the end; viewport shots retain actual fixed navigation.
 const fullPageStyle='.btm-tabs { position: static !important; margin-top: 24px !important; }';
 const tripReady=async page=>{
  await expect(page.getByRole('heading',{name:'今日足跡',exact:true})).toBeVisible({timeout:60000});
  await expect(page.getByText('載入成員名冊中…',{exact:true})).toHaveCount(0,{timeout:60000});
  await page.waitForLoadState('networkidle',{timeout:30000});
  await page.evaluate(()=>document.fonts.ready);
 };
 const directory='docs/launch/shots/unified';mkdirSync(directory,{recursive:true});
 try{
  for(const viewport of [{width:390,height:844},{width:1280,height:800}]){
   const context=await browser.newContext({viewport,reducedMotion:'reduce'});
   // Real Supabase sessions, in memory only. No fake routes or response fixtures.
   await context.addInitScript(({key,session})=>{localStorage.setItem(key,JSON.stringify(session));localStorage.setItem('app-theme','sky');},{key:storageKey(s.API_URL),session:owner.session});
   const page=await context.newPage();
   const navigate=url=>page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',route=>{const u=new URL(route.request().url());return [origin,s.API_URL].includes(u.origin)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();});
   const shot=async(name,fullPage=true)=>{
    await page.evaluate(()=>document.fonts.ready);
    const text=await page.locator('body').innerText();assert.doesNotMatch(text,/PRIVATE_|eyJ[A-Za-z0-9_-]{20}|postgresql:\/\//);
    await page.screenshot({path:`${directory}/${name}-${viewport.width}x${viewport.height}.png`,fullPage,animations:'disabled',style:fullPage?fullPageStyle:undefined});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' horizontal overflow');
   };
   await navigate(origin+'/oauth/authorize?'+consentQuery);await expect(page.getByRole('button',{name:'連接旅行紀錄',exact:true})).toBeEnabled({timeout:60000});
   await expect(page.getByLabel('允許 AI 直接執行可復原的修改')).toBeChecked();await expect(page.locator('details')).not.toHaveAttribute('open','');await shot('owner-consent-collapsed');
   await page.getByText('進階設定',{exact:true}).click();await page.getByRole('radio',{name:'僅指定旅程',exact:true}).check();await expect(page.getByRole('button',{name:'連接旅行紀錄',exact:true})).toBeDisabled();await expect(page.getByRole('status').filter({hasText:'請選擇至少一趟旅程'})).toBeVisible();await shot('owner-consent-advanced-disabled');
   await navigate(origin+'/settings/connections');await expect(page.getByText('合成 Claude',{exact:true})).toBeVisible({timeout:60000});await expect(page.getByText('指定旅程：無',{exact:true})).toHaveCount(0);await expect(page.getByText('排除旅程：無',{exact:true})).toHaveCount(0);await expect(page.getByText('重新連線即可改為長期連線',{exact:true})).toHaveCount(2);await shot('owner-connections');
   await navigate(origin+'/trip/'+tripId);await expect(page.getByRole('heading',{name:'一起安排這趟旅程'})).toBeVisible({timeout:60000});await expect(page.locator('section[aria-label="共同行程"]').getByRole('heading',{name:'合成首爾旅店',exact:true})).toBeVisible();await expect(page.getByRole('combobox',{name:'合成首爾旅店 負責人'}).locator('option:checked')).toHaveText('合成旅伴乙');const shared=page.locator('section[aria-label="共同行程"]');
   const assignee=page.getByRole('combobox',{name:'ZZ202 負責人'});
   const statuses=page.getByRole('group',{name:'ZZ202 預訂狀態'});
   const confirm=async()=>{await page.getByRole('dialog').getByRole('button',{name:'確認更新',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);};
   const undo=async()=>{
    const history=shared.locator('details').filter({has:page.locator('summary').filter({hasText:'變更紀錄'})});
    await history.locator('summary').click();
    await history.locator('.mates-diff').filter({hasText:'ZZ202'}).getByRole('button',{name:'復原我的變更',exact:true}).first().click();
    await confirm();await history.locator('summary').click();
   };
   await assignee.selectOption({label:'合成旅主（我）'});await confirm();
   await expect(assignee.locator('option:checked')).toHaveText('合成旅主（我）');
   await undo();await expect(assignee).toHaveValue('');
   await statuses.getByRole('button',{name:'已預訂',exact:true}).click();await confirm();
   await expect(statuses.getByRole('button',{name:'已預訂',exact:true})).toHaveAttribute('aria-pressed','true');
   await undo();await expect(statuses.getByRole('button',{name:'待確認',exact:true})).toHaveAttribute('aria-pressed','true');
   await assignee.selectOption({label:'合成旅主（我）'});await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();await expect(assignee).toHaveValue('');
   await tripReady(page);await page.evaluate(()=>scrollTo(0,0));await shot('owner-shared-flight-lodging');await page.locator('section[aria-label="共同行程"]').evaluate(el=>el.scrollIntoView({block:'start'}));await shot('owner-shared-planner-flight-focus',false);await page.locator('section[aria-label="共同行程"]').getByRole('heading',{name:'合成首爾旅店',exact:true}).evaluate(el=>el.closest('.mates-card').scrollIntoView({block:'start'}));await shot('owner-shared-lodging-focus',false);await shared.getByRole('heading',{name:'ZZ101',exact:true}).evaluate(el=>el.closest('.mates-card').scrollIntoView({block:'center'}));await shot('owner-shared-departure-flight-focus',false);
   const day=page.getByRole('region',{name:'本日共同行程',exact:true});
   await expect(day).toBeVisible();await expect(day.locator('select, .mates-card')).toHaveCount(0);
   assert.ok(await day.locator('.mates-day-list').evaluate(el=>el.scrollWidth<=el.clientWidth),'day rows fully readable without horizontal scroll');
   await day.evaluate(el=>el.scrollIntoView({block:'center'}));await shot('owner-day-shared-focus',false);
   const target=await day.locator('a').first().getAttribute('href');await day.locator('a').first().click();await expect(page.locator(target)).toBeFocused();
   await expect(page.locator('section[aria-label="共同行程"] .mates-assignee select').first()).toHaveCSS('min-height','44px');
   const overlap=await page.evaluate(()=>{const fabBounds=document.querySelector('.detail-fab').getBoundingClientRect(),b=document.querySelector('section[aria-label="共同行程"] select').getBoundingClientRect();return fabBounds.left<b.right&&fabBounds.right>b.left&&fabBounds.top<b.bottom&&fabBounds.bottom>b.top;});assert.equal(overlap,false,'add button must not overlap planner');

   await navigate(origin+'/trip/'+legacy);await expect(page.getByRole('heading',{name:'一起安排這趟旅程'})).toBeVisible({timeout:60000});await expect(page.locator('section[aria-label="共同行程"]').getByRole('heading',{name:'合成舊旅店',exact:true})).toBeVisible();await tripReady(page);await shot('owner-legacy-trip');await page.locator('section[aria-label="共同行程"]').evaluate(el=>el.scrollIntoView({block:'start'}));await shot('owner-legacy-summary-focus',false);
   await navigate(origin+'/trip/'+tidyTrip);await expect(page.getByRole('button',{name:'整理既有航班與住宿',exact:true})).toBeVisible({timeout:60000});await page.getByRole('button',{name:'整理既有航班與住宿',exact:true}).click();await expect(page.getByRole('dialog').getByText('合成歷史旅店',{exact:true})).toBeVisible();await expect(page.getByRole('dialog')).toHaveClass(/modal-content-visible/);assert.doesNotMatch(await page.getByRole('dialog').innerText(),/2035-|Asia\/|dep_local|check_in/);await shot('owner-tidy-preview',false);await page.getByRole('button',{name:'取消',exact:true}).click();
   await navigate(origin+`/trip/${tripId}/ai-confirm/${proposal}`);await expect(page.getByText('新增支出：合成待確認晚餐',{exact:true})).toBeVisible({timeout:60000});await expect(page.getByRole('button',{name:'確認並執行',exact:true})).toBeDisabled();await shot('owner-tier3-confirm');
   await context.close();
   const mate=await browser.newContext({viewport,reducedMotion:'reduce'});await mate.addInitScript(({key,session})=>{localStorage.setItem(key,JSON.stringify(session));localStorage.setItem('app-theme','sky');},{key:storageKey(s.API_URL),session:a.session});await mate.route('**/*',route=>[origin,s.API_URL].includes(new URL(route.request().url()).origin)?route.continue():route.abort());const friend=await mate.newPage();friend.on('pageerror',e=>errors.push(e.message));await friend.goto(origin+'/trip/'+tripId,{waitUntil:'domcontentloaded',timeout:60000});await expect(friend.getByRole('heading',{name:'一起安排這趟旅程'})).toBeVisible({timeout:60000});await tripReady(friend);assert.doesNotMatch(await friend.locator('body').innerText(),/PRIVATE_|eyJ[A-Za-z0-9_-]{20}|postgresql:\/\//);assert.ok(await friend.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await friend.screenshot({path:`${directory}/friend-a-shared-${viewport.width}x${viewport.height}.png`,fullPage:true,style:fullPageStyle});await mate.close();
  }
  assert.deepEqual(errors,[],'browser runtime errors');
 }finally{await browser.close();}
}
