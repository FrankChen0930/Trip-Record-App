import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import {storageKey} from '../local/verify-support.mjs';
// Next's route announcer is framework infrastructure; all app alerts still fail the checks.
const appAlerts=page=>page.getByRole('alert').and(page.locator(':not([id="__next-route-announcer__"])'));
export async function unifiedScreenshots({s,owner,a,origin,tripId,legacy,tidyTrip,consentQuery,proposal}){
 const browser=await chromium.launch({headless:true}),errors=[];
 // Full-page evidence lays the fixed tabs out at the end; viewport shots retain actual fixed navigation.
 const fullPageStyle='.btm-tabs { position: static !important; margin-top: 24px !important; }';
 const simplified=async page=>{
  await expect(page.getByRole('heading',{name:'一起安排這趟旅程',exact:true})).toHaveCount(0);
  await expect(page.getByRole('region',{name:'共同行程',exact:true})).toHaveCount(0);
  await expect(page.getByText('貼上 AI 整理結果',{exact:true})).toHaveCount(0);
 };
 const tripReady=async page=>{
  await expect(page.getByRole('heading',{name:'今日足跡',exact:true})).toBeVisible({timeout:60000});
  await expect(page.getByText('載入成員名冊中…',{exact:true})).toHaveCount(0,{timeout:60000});
  await expect(page.getByRole('heading',{name:'今天',exact:true})).toBeVisible();
  await expect(page.getByRole('group',{name:'選擇行程日期',exact:true})).toBeVisible();
  await simplified(page);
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
    await simplified(page);
    await expect(appAlerts(page)).toHaveCount(0);
    const text=await page.locator('body').innerText();assert.doesNotMatch(text,/PRIVATE_|eyJ[A-Za-z0-9_-]{20}|postgresql:\/\//);
    await page.screenshot({path:`${directory}/${name}-${viewport.width}x${viewport.height}.png`,fullPage,animations:'disabled',style:fullPage?fullPageStyle:undefined});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' horizontal overflow');
   };
   await navigate(origin+'/oauth/authorize?'+consentQuery);await expect(page.getByRole('button',{name:'連接旅行紀錄',exact:true})).toBeEnabled({timeout:60000});
   await expect(page.getByLabel('允許 AI 直接執行可復原的修改')).toBeChecked();await expect(page.locator('details')).not.toHaveAttribute('open','');await shot('owner-consent-collapsed');
   await page.getByText('進階設定',{exact:true}).click();await page.getByRole('radio',{name:'僅指定旅程',exact:true}).check();await expect(page.getByRole('button',{name:'連接旅行紀錄',exact:true})).toBeDisabled();await expect(page.getByRole('status').filter({hasText:'請選擇至少一趟旅程'})).toBeVisible();await shot('owner-consent-advanced-disabled');
   await navigate(origin+'/oauth/authorize?'+consentQuery);
   const consentResponse=page.waitForResponse(response=>response.url()===origin+'/api/ai/connect/consent' && response.request().method()==='POST');
   const consentCallback=page.waitForURL(u=>u.origin===origin && u.pathname==='/synthetic-callback' && !!u.searchParams.get('code'),{timeout:60000});
   await page.getByRole('button',{name:'連接旅行紀錄',exact:true}).click();
   const consentResult=await consentResponse;assert.equal(consentResult.status(),200);
   await consentCallback;
   const callbackURL=new URL(page.url()),authorizeQuery=new URLSearchParams(consentQuery);
   assert.ok(callbackURL.searchParams.get('code'),'one click issues authorization code');
   assert.equal(callbackURL.searchParams.has('error'),false,'authorization callback has no error');
   if(authorizeQuery.has('state'))assert.equal(callbackURL.searchParams.get('state'),authorizeQuery.get('state'),'authorization state round-trips');
   await navigate(origin+'/settings/connections');await expect(page.getByText('合成 Claude',{exact:true})).toBeVisible({timeout:60000});await expect(page.getByText('指定旅程：無',{exact:true})).toHaveCount(0);await expect(page.getByText('排除旅程：無',{exact:true})).toHaveCount(0);await expect(page.getByText('重新連線即可改為長期連線',{exact:true})).toHaveCount(2);await shot('owner-connections');
   const home=async(id=tripId)=>{await navigate(origin+'/trip/'+id+'?day=1');await tripReady(page);};
   const wallet=async(id=tripId)=>{await navigate(origin+'/trip/'+id+'/wallet');await expect(page.getByRole('region',{name:'共同訂位',exact:true})).toBeVisible({timeout:60000});await expect(page.getByText('確認待整理項目中…',{exact:true})).toHaveCount(0);};
   const noTidy=()=>expect(page.getByRole('button',{name:/^整理既有航班與住宿/})).toHaveCount(0);
   await home();
   await expect(page.getByRole('heading',{name:'合成共享韓國行',exact:true})).toBeVisible();
   await expect(page.locator('.trip-detail-cover')).toBeVisible();
   const avatars=page.getByRole('link',{name:/^旅伴管理 · \d+ 位旅伴$/});
   await expect(avatars.getByRole('img',{name:/^旅伴：/})).toBeVisible();
   await expect(page.getByRole('button',{name:'新增行程 · 加行程',exact:true})).toBeEnabled();
   for(const name of ['開票夾','記一筆','去投票'])await expect(page.locator('.detail-quick-area').getByRole('link',{name,exact:true})).toBeVisible();
   await expect(page.getByRole('group',{name:'選擇行程日期'}).getByRole('button').filter({hasText:'Day 1'})).toHaveAttribute('aria-pressed','true');
   const day=page.getByRole('region',{name:'固定航班與住宿',exact:true});
   const flightRow=day.getByRole('article').filter({hasText:'固定航班 · ZZ101'});
   const lodgingRow=day.getByRole('article').filter({hasText:'固定住宿 · 合成首爾旅店'});
   await expect(flightRow).toHaveCount(1);await expect(lodgingRow).toHaveCount(1);
   await expect(lodgingRow).toContainText('負責人：合成旅伴乙 · 已預訂');
   await expect(page.locator('.detail-timeline')).toContainText('合成河岸散步');
   await expect(day.locator('select, .mates-card')).toHaveCount(0);
   for(const row of [flightRow,lodgingRow])assert.ok(await row.evaluate(el=>el.scrollWidth<=el.clientWidth),'merged timeline row fully readable');
   await shot('owner-shared-flight-lodging');await flightRow.scrollIntoViewIfNeeded();await shot('owner-day-shared-focus',false);
   const target=await flightRow.getByRole('link',{name:'查看原訂單 · 開啟票夾',exact:true}).getAttribute('href');
   await flightRow.getByRole('link',{name:'查看原訂單 · 開啟票夾',exact:true}).click();
   await expect(page).toHaveURL(origin+target);await expect(page.locator('#'+target.split('#')[1])).toBeFocused();
   await wallet();await noTidy();
   const shared=page.getByRole('region',{name:'共同訂位',exact:true});
   await expect(shared.locator('.mates-card')).toHaveCount(3);
   for(const name of ['ZZ101 TPE → ICN','ZZ202 ICN → TPE','🏨 合成首爾旅店'])await expect(shared.getByRole('heading',{name,exact:true})).toHaveCount(1);
   await expect(page.getByRole('combobox',{name:'合成首爾旅店 負責人'}).locator('option:checked')).toHaveText('合成旅伴乙');
   await expect(page.getByRole('group',{name:'合成首爾旅店 預訂狀態'}).getByRole('button',{name:'已預訂',exact:true})).toHaveAttribute('aria-pressed','true');
   const assignee=page.getByRole('combobox',{name:'ZZ202 負責人'});
   const statuses=page.getByRole('group',{name:'ZZ202 預訂狀態'});
   const confirm=async()=>{await page.getByRole('dialog').getByRole('button',{name:'確認更新',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);};
   const undo=async()=>{
    await home();await page.getByRole('button',{name:'更多',exact:true}).click();
    await page.getByRole('dialog',{name:'更多',exact:true}).getByRole('link',{name:'操作紀錄',exact:true}).click();
    await expect(page.getByRole('heading',{name:'操作紀錄',exact:true})).toBeVisible();
    const history=page.getByRole('region',{name:'操作紀錄',exact:true});
    await history.locator('.mates-diff').filter({hasText:'ZZ202'}).getByRole('button',{name:'復原我的變更',exact:true}).first().click();
    await confirm();await shot('owner-activity-undo');await wallet();
   };
   await assignee.selectOption({label:'合成旅主（我）'});await confirm();
   await expect(assignee.locator('option:checked')).toHaveText('合成旅主（我）');
   await undo();await expect(assignee).toHaveValue('');
   await statuses.getByRole('button',{name:'已預訂',exact:true}).click();await confirm();
   await expect(statuses.getByRole('button',{name:'已預訂',exact:true})).toHaveAttribute('aria-pressed','true');
   await undo();await expect(statuses.getByRole('button',{name:'待確認',exact:true})).toHaveAttribute('aria-pressed','true');
   await assignee.selectOption({label:'合成旅主（我）'});await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();await expect(assignee).toHaveValue('');
   await expect(assignee).toHaveCSS('min-height','44px');
   const lodgingCard=shared.locator('.mates-card').filter({has:page.getByRole('heading',{name:'🏨 合成首爾旅店',exact:true})});
   await lodgingCard.scrollIntoViewIfNeeded();await shot('owner-shared-lodging-focus',false);
   await shared.locator('.mates-card').filter({has:page.getByRole('heading',{name:'ZZ101 TPE → ICN',exact:true})}).scrollIntoViewIfNeeded();await shot('owner-shared-departure-flight-focus',false);
   await home();await avatars.click();await expect(page.getByRole('heading',{name:'旅伴管理',exact:true})).toBeVisible();
   await expect(page.getByRole('heading',{name:'本趟旅伴（3）',exact:true})).toBeVisible();
   const planner=page.getByRole('combobox',{name:'主要安排者',exact:true});
   await expect(planner.locator('option:checked')).toHaveText('合成旅伴甲');
   await expect(planner).toHaveCSS('min-height','44px');
   await planner.scrollIntoViewIfNeeded();
   const overlap=await planner.evaluate(el=>{const bounds=el.getBoundingClientRect(),tabs=document.querySelector('.btm-tabs').getBoundingClientRect();return bounds.left<tabs.right&&bounds.right>tabs.left&&bounds.top<tabs.bottom&&bounds.bottom>tabs.top;});assert.equal(overlap,false,'navigation must not overlap planner');
   await noTidy();await shot('owner-shared-planner-flight-focus',false);

   await home(legacy);await expect(page.getByRole('heading',{name:'合成舊旅程',exact:true})).toBeVisible();
   await expect(appAlerts(page)).toHaveCount(0);await shot('owner-legacy-trip');
   await page.getByRole('link',{name:/^旅伴管理 · \d+ 位旅伴$/}).click();
   // SQL 08 participant/read includes active group members when no trip_participants exist.
   // fixture() groups owner/A; demo step 08 adds spectator. B's invite joins only the new trip.
   const legacyHeading=page.getByRole('heading',{name:'本趟旅伴（3）',exact:true});
   await expect(legacyHeading).toBeVisible({timeout:60000});
   const legacyRoster=legacyHeading.locator('..').getByRole('listitem');
   await expect(legacyRoster).toHaveCount(3);
   // SQL orders by random member UUID, so assert exact labels without assuming roster order.
   for(const name of ['合成旅主（我）','合成旅伴甲','合成旁觀者'])await expect(legacyRoster.and(page.getByText(name,{exact:true}))).toHaveCount(1);
   await shot('owner-legacy-mates');
   await wallet(legacy);
   // WalletPage sourceContent uses BookingCards' accessible lodging heading; step 08 A claims it.
   const legacyCard=page.getByRole('region',{name:'共同訂位',exact:true}).locator('.mates-card').filter({has:page.getByRole('heading',{name:'🏨 合成舊旅店',exact:true})});
   await expect(legacyCard).toHaveCount(1);
   await expect(legacyCard.getByRole('combobox',{name:'合成舊旅店 負責人',exact:true}).locator('option:checked')).toHaveText('合成旅伴甲');
   await noTidy();await legacyCard.scrollIntoViewIfNeeded();await shot('owner-legacy-summary-focus',false);
   await home(tidyTrip);await noTidy();await wallet(tidyTrip);
   const tidy=page.getByRole('button',{name:'整理既有航班與住宿（2 筆）',exact:true});
   // seedHistorical() has one flight and one stay; MatesPanel + presentation format the public rows.
   await expect(tidy).toBeVisible({timeout:60000});await tidy.click();
   const tidyDialog=page.getByRole('dialog',{name:'整理既有航班與住宿',exact:true});
   await expect(tidyDialog.getByRole('listitem')).toHaveText(['航班 ZZ303 TPE→ICN 1/16 09:00→12:00','住宿 合成歷史旅店 1/16–1/20']);
   await expect(tidyDialog).toHaveClass(/modal-content-visible/);assert.doesNotMatch(await tidyDialog.innerText(),/2035-|Asia\/|dep_local|check_in/);await shot('owner-tidy-preview',false);await tidyDialog.getByRole('button',{name:'取消',exact:true}).click();
   // CreatePreview renders the step 07 expense name; ConnectionPage requires payer/splits first.
   await navigate(origin+`/trip/${tripId}/ai-confirm/${proposal}`);await expect(page.getByRole('heading',{name:'新增支出：合成待確認晚餐',exact:true})).toBeVisible({timeout:60000});await expect(page.getByRole('combobox',{name:'付款人',exact:true})).toHaveValue('');await expect(page.getByRole('button',{name:'確認並執行',exact:true})).toBeDisabled();await shot('owner-tier3-confirm');
   await context.close();
   const mate=await browser.newContext({viewport,reducedMotion:'reduce'});await mate.addInitScript(({key,session})=>{localStorage.setItem(key,JSON.stringify(session));localStorage.setItem('app-theme','sky');},{key:storageKey(s.API_URL),session:a.session});await mate.route('**/*',route=>[origin,s.API_URL].includes(new URL(route.request().url()).origin)?route.continue():route.abort());const friend=await mate.newPage();friend.on('pageerror',e=>errors.push(e.message));await friend.goto(origin+'/trip/'+tripId,{waitUntil:'domcontentloaded',timeout:60000});await expect(friend.getByRole('heading',{name:'合成共享韓國行',exact:true})).toBeVisible({timeout:60000});await tripReady(friend);await expect(friend.getByText('固定航班 · ZZ101 TPE → ICN',{exact:true})).toHaveCount(1);await expect(friend.getByText('固定住宿 · 合成首爾旅店',{exact:true})).toHaveCount(1);await expect(appAlerts(friend)).toHaveCount(0);assert.doesNotMatch(await friend.locator('body').innerText(),/PRIVATE_|eyJ[A-Za-z0-9_-]{20}|postgresql:\/\//);assert.ok(await friend.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await friend.screenshot({path:`${directory}/friend-a-shared-${viewport.width}x${viewport.height}.png`,fullPage:true,style:fullPageStyle});await mate.close();
  }
  assert.deepEqual(errors,[],'browser runtime errors');
 }finally{await browser.close();}
}
