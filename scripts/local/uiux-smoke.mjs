/** Real u UI acceptance: responsive/themes, navigation, identity and fault states. */
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync,existsSync,unlinkSync} from 'node:fs';
import {chromium,expect as pwExpect} from '@playwright/test';
import {status,guard,instance,sql} from './common.mjs';
import {literal as q} from './verify-support.mjs';
import {readCredentials} from './seed-data.mjs';
import {tripA,tripB,seedUiux} from './uiux-seed.mjs';
const expect=pwExpect.configure({timeout:45000});
guard();const s=status('u'),credentials=readCredentials('u',instance('u').directory),origin='http://localhost:3300';
const browser=await chromium.launch({headless:true});
const results=[],errors=[],registrations=[];
const out=process.argv[2]??'/tmp/uiux-smoke';mkdirSync(out,{recursive:true});
let context,page,step='start';const mode=process.argv[3]??'all';
const requestedWidth=process.argv[4]?Number(process.argv[4]):null,requestedTheme=process.argv[5]??null;
assert.ok(['all','matrix','deep','home'].includes(mode));assert.ok(requestedWidth===null || [360,390,430,1440].includes(requestedWidth));assert.ok(requestedTheme===null || ['sky','postcard','aurora'].includes(requestedTheme));
const ready=async(settled=true)=>{
 await expect(page.getByText('確認登入狀態中…',{exact:true})).toHaveCount(0);
 await expect(page.getByRole('heading').first()).toBeVisible();
 await expect(page.getByText('載入成員名冊中…',{exact:true})).toHaveCount(0);
 if(settled){await expect(page.getByText('確認待整理項目中…',{exact:true})).toHaveCount(0);await expect(page.getByText(/^(?:載入|正在(?:載入|確認)|確認(?:登入|成員|旅程)).*(?:中|…|\.\.\.)$/)).toHaveCount(0);await page.waitForLoadState('networkidle',{timeout:30000});}
 await page.evaluate(()=>document.fonts.ready);
};
const nav=async path=>{step=path;console.log('CHECK '+mode+' '+path);await page.goto(origin+path,{waitUntil:'domcontentloaded'});await ready();};
async function login(index=0){
 await nav('/login');await page.getByLabel('合成帳號信箱').fill(credentials.accounts[index]);await page.getByLabel('本次本機密碼').fill(credentials.password);await page.getByRole('button',{name:'本機登入',exact:true}).click();
 await expect(page.getByRole('link',{name:'進入首頁',exact:true})).toBeVisible();await page.getByRole('link',{name:'進入首頁',exact:true}).click();await expect(page).toHaveURL(origin+'/');await ready();
}
async function create(viewport,theme){
 context=await browser.newContext({viewport,reducedMotion:'reduce'});
 await context.route('**/*',route=>{const u=new URL(route.request().url());return [origin,s.API_URL].includes(u.origin)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();});
 await context.addInitScript(theme=>{
  localStorage.setItem('app-theme',theme);
  window.toolAudit={registered:[],removed:[]};
  Object.defineProperty(navigator,'modelContext',{configurable:true,value:{registerTool(tool){window.toolAudit.registered.push(tool.name);},unregisterTool(name){window.toolAudit.removed.push(name);}}});
 },theme);
 page=await context.newPage();page.on('pageerror',e=>errors.push({step,message:e.message}));
}
async function newTripFlow(width){
 const title=`合成前端新增驗收-${width}-${crypto.randomUUID()}`;let createdId,deleted=false;
 try{
  await nav('/');const create=page.getByRole('button',{name:'建立旅程',exact:true}).first();
  await create.click();await page.getByRole('dialog').getByLabel('旅程名稱',{exact:true}).fill(title);await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByText(title,{exact:true})).toHaveCount(0);
  await create.click();const dialog=page.getByRole('dialog');await dialog.getByLabel('旅程名稱',{exact:true}).fill(title);await dialog.getByLabel('開始日期',{exact:true}).fill('2035-01-16');await dialog.getByLabel('結束日期',{exact:true}).fill('2035-01-18');await dialog.getByRole('button',{name:'建立旅程',exact:true}).click();await expect(dialog).toHaveCount(0);
  const card=page.locator('[data-trip-card]').filter({has:page.getByRole('heading',{name:title,exact:true})});await expect(card).toBeVisible();createdId=await card.getAttribute('data-trip-card');assert.match(createdId,/^[0-9a-f-]{36}$/i);
  await card.locator('a.home-trip-link').click();await expect(page).toHaveURL(origin+'/trip/'+createdId);await ready();await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();await expect(page.locator('.detail-days')).toBeVisible();
  await page.getByRole('link',{name:'開票夾',exact:true}).click();await expect(page).toHaveURL(origin+'/trip/'+createdId+'/wallet');await ready();await expect(page.getByText('沒有符合條件的票券',{exact:true})).toBeVisible();await expect(page.getByText('確認待整理項目中…',{exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:/整理既有航班與住宿（/})).toHaveCount(0);
  await nav('/');await page.getByRole('button',{name:'刪除 '+title,exact:true}).click();await page.getByRole('button',{name:'刪除',exact:true}).click();
  // Existing DB FK blocks direct trip deletion; verify honest failure, never count it as success.
  await expect(page.getByText('刪除失敗：此旅程仍有成員或關聯資料，目前無法刪除。資料已保留，請聯絡管理員。',{exact:true})).toBeVisible();await expect(page.locator(`[data-trip-card="${createdId}"]`)).toHaveCount(1);
 }finally{
  // Cleanup only this just-created synthetic trip if an assertion interrupted its UI deletion.
  if(!deleted){const ids=createdId?[createdId]:sql(s.DB_URL,`select id from trips where name=${q(title)}`,{readonly:true}).trim().split('\n').filter(Boolean);assert.ok(ids.length<=1);for(const id of ids){assert.match(id,/^[0-9a-f-]{36}$/i);sql(s.DB_URL,`begin;delete from trip_participants where trip_id in(select id from trips where id=${q(id)}::uuid and name=${q(title)});delete from trips where id=${q(id)}::uuid and name=${q(title)};commit;`);}}
 }
}
async function layout(label){
 if(/\/(wallet|mates)$/.test(new URL(page.url()).pathname)){
  const gutter=await page.evaluate(()=>{
   const hero=document.querySelector('.ui-page-head')?.getBoundingClientRect();
   return [...document.querySelectorAll('main > .mates > :is(.ui-panel,.ui-disclosure), main.mates-page > .ui-disclosure')].map(n=>{const r=n.getBoundingClientRect();return {label:n.textContent.slice(0,30),left:Math.abs(r.left-hero.left),right:Math.abs(r.right-hero.right)};});
  });
  assert.deepEqual(gutter.filter(r=>r.left>1||r.right>1),[],label+' hero gutter');
 }
 if(new URL(page.url()).pathname.endsWith('/wallet')){
  await expect(page.getByText('確認待整理項目中…',{exact:true})).toHaveCount(0);
  const section=page.locator('details.travel-bookings');await expect(section).toHaveCount(1);
  await expect(section.locator('[id^="booking-flight-"], [id^="booking-lodging-"]')).toHaveCount(3);
  const ids=await page.locator('[id^="booking-flight-"], [id^="booking-lodging-"]').evaluateAll(nodes=>nodes.map(n=>n.id));assert.equal(new Set(ids).size,3);assert.equal(ids.length,3);
  const sharedCards=page.locator('.mates-card');assert.equal(await section.locator('.mates-card').count(),await sharedCards.count());
  const tidy=page.getByRole('button',{name:/整理既有航班與住宿（/});
  if(await tidy.count())assert.ok(await section.evaluate(n=>n.previousElementSibling?.textContent.includes('整理既有航班與住宿（')),'tidy immediately above bookings');
 }

 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const invalid=await page.locator('input, select, textarea').evaluateAll(nodes=>nodes.filter(n=>{const r=n.getBoundingClientRect();return r.width>0&&!n.closest('details:not([open]) > :not(summary), [aria-hidden=true], [inert]')&&(r.left<0 || r.right>innerWidth+1);}).map(n=>n.getAttribute('aria-label')||n.name||n.tagName));
 assert.deepEqual(invalid,[],label+' form overflow');
 await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
 // At document end, navigation padding must allow the final normal-flow control to surface.
 const covered=await page.evaluate(()=>{
  const controls=[...document.querySelectorAll('button,a[href],summary')].filter(n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&!n.closest('[role=dialog], .btm-tabs, .theme-switcher, [aria-hidden=true], [inert], details:not([open]) > :not(summary)');});
  const n=controls.at(-1);if(!n)return null;
  const r=n.getBoundingClientRect();if(r.top<0 || r.bottom>innerHeight)return null;
  const hit=document.elementFromPoint(Math.max(1,Math.min(innerWidth-1,r.left+r.width/2)),r.top+r.height/2);
  return hit && !n.contains(hit) && !hit.contains(n) ? n.textContent?.trim():null;
 });
 assert.equal(covered,null,label+' last control covered');
 if(new URL(page.url()).pathname.endsWith('/mates')){
  const clearance=await page.evaluate(()=>{
   const row=[...document.querySelectorAll('main > details > summary')].at(-1)?.getBoundingClientRect();
   const nav=document.querySelector('.btm-tabs')?.getBoundingClientRect();
   return !row || row.bottom<=Math.min(innerHeight,nav && nav.height>0?nav.top:innerHeight);
  });assert.ok(clearance,label+' final member management row clears bottom nav');
 }
 results.push({label,overflow:false,lastControlCovered:false});
}
try{
 if(mode!=='deep')for(const width of [360,390,430,1440].filter(w=>!requestedWidth || w===requestedWidth))for(const theme of ['sky','postcard','aurora'].filter(t=>!requestedTheme || t===requestedTheme)){
  await create({width,height:width===1440?900:844},theme);await login();await expect(page.locator('html')).toHaveAttribute('data-app-theme',theme);
  for(const path of ['/',`/trip/${tripA}`,`/trip/${tripB}`,`/trip/${tripA}/wallet`,`/trip/${tripB}/wallet`,`/trip/${tripB}/mates`,`/trip/${tripB}/activity`,`/trip/${tripB}/data`,`/trip/${tripB}/plan`,`/trip/${tripB}/expense`,`/trip/${tripB}/photos`,`/trip/${tripB}/journal`,`/trip/${tripB}/memo`,`/trip/${tripB}/recycle`,`/trip/${tripB}/settings`,'/groups','/members','/places','/manage','/settings','/settings/connections',`/trip/${tripB}/import`]){
   if(mode==='home' && path!=='/')continue;
   await nav(path);await layout(`${width}/${theme}${path}`);
   if(path===`/trip/${tripA}`){await page.evaluate(()=>scrollTo(0,0));const bounds=await page.locator('.detail-days').boundingBox();assert.ok(bounds.y+bounds.height<844-64,'predeparture strip visible above bottom navigation');}
  }
  console.log(`PASS smoke width=${width} theme=${theme} pages=${mode==='home'?1:22}`);await context.close();
 }
 if(mode==='all' || mode==='deep')for(const width of [390,1440].filter(w=>!requestedWidth || w===requestedWidth)){
  await seedUiux(s);
  // Deep-only fixture extends the baseline with the original fixed-reference contract.
  sql(s.DB_URL,`insert into travel_timeline_refs select trip_id,'flight_segment',id from flight_segments where trip_id=${q(tripB)} union all select trip_id,'lodging_stay',id from lodging_stays where trip_id=${q(tripB)} on conflict do nothing;`);
  await create({width,height:width===390?844:900},'sky');await login();await newTripFlow(width);
  let releaseTrip,tripHeld=false;const tripGate=new Promise(resolve=>releaseTrip=resolve);
  await context.route('**/rest/v1/trips?*',async route=>{if(new URL(route.request().url()).searchParams.get('id')===`eq.${tripB}`){tripHeld=true;await tripGate;}return route.continue();});
  await page.goto(origin+`/trip/${tripB}`,{waitUntil:'domcontentloaded'});await expect.poll(()=>tripHeld).toBe(true);await expect(page.locator('.detail-mates-entry')).toHaveAttribute('href',`/trip/${tripB}/mates`);releaseTrip();await expect(page.getByRole('heading',{name:'合成釜山行（旅途中 Day 2）',exact:true})).toBeVisible();await context.unroute('**/rest/v1/trips?*');
  await nav(`/trip/${tripB}?day=3`);await expect(page.locator('.detail-days button[aria-pressed=true]')).toContainText('Day 3');
  await expect.poll(()=>page.evaluate(()=>window.toolAudit.registered.length)).toBe(3);
  const shared=await page.evaluate(async ({api,key:anonKey})=>{const key=Object.keys(localStorage).find(k=>k.endsWith('-auth-token'));const auth=JSON.parse(localStorage.getItem(key));return fetch(api+'/rest/v1/rpc/app_mates_read',{method:'POST',headers:{apikey:anonKey,Authorization:'Bearer '+auth.access_token,'Content-Type':'application/json'},body:JSON.stringify({p_trip:'10000000-0000-4000-8000-000000000041'})}).then(r=>r.json());},{api:s.API_URL,key:s.ANON_KEY});
  assert.equal(shared.items.length,3);
  await nav(`/trip/${tripB}/mates`);const planner=page.getByLabel('主要安排者');const coordinator=shared.participants.find(p=>p.id!==shared.me);await planner.selectOption(coordinator.id);await page.getByRole('dialog').getByRole('button',{name:'確認更新',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(planner).toHaveValue(coordinator.id);await expect(page.getByText('管理同行成員與資格',{exact:true})).toBeVisible();
  await page.getByText('邀請新旅伴',{exact:true}).click();await page.getByRole('button',{name:'建立單次邀請連結',exact:true}).click();await expect(page.getByTestId('one-time-link')).toBeVisible();await page.getByRole('button',{name:'撤銷邀請',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'確認更新',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByTestId('one-time-link')).toHaveCount(0);await expect(page.getByRole('button',{name:'撤銷邀請',exact:true})).toHaveCount(0);
  await nav(`/trip/${tripB}?day=3`);await expect(page.locator('.detail-days button[aria-pressed=true]')).toContainText('Day 3');
  await expect(page.locator('.detail-fixed-stop')).toHaveCount(1);const source=page.getByRole('link',{name:'查看原訂房 · 查看',exact:true});await source.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));const before=await page.evaluate(()=>scrollY);
  await source.click();await expect(page).toHaveURL(/\/wallet#shared-/);await ready();
  await expect.poll(()=>page.evaluate(()=>window.toolAudit.removed.length)).toBe(3);
  await page.getByRole('link',{name:'返回旅程',exact:true}).click();await ready();
  await expect(page.locator('.detail-days button[aria-pressed=true]')).toContainText('Day 3');
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(before);
  // Legacy hash redirects to the shared booking's actual ID, not its source booking ID.
  await nav(`/trip/${tripB}?day=3#shared-${shared.items[0].id}`);
  await expect(page).toHaveURL(new RegExp(`/wallet#shared-${shared.items[0].id}$`));
  await expect(page.locator(`#shared-${shared.items[0].id}`)).toBeFocused();
  await page.getByRole('link',{name:'返回旅程',exact:true}).click();await expect(page).toHaveURL(new RegExp(`/trip/${tripB}\\?day=3`));await ready();
  await expect(page.locator('.detail-days button[aria-pressed=true]')).toContainText('Day 3');
  // Mobile and desktop controls mutate the real shared booking, then undo only the latest change.
  const booking=shared.items.find(i=>i.summary.name==='ZZ302');
  await nav(`/trip/${tripB}/wallet#shared-${booking.id}`);
  const assigned=page.getByRole('combobox',{name:'ZZ302 負責人',exact:true});
  const target=shared.participants.find(p=>p.id!==shared.me && p.id!==booking.assignee);
  await assigned.selectOption(target.id);await page.getByRole('dialog').getByRole('button',{name:'確認更新',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(assigned).toHaveValue(target.id);
  const state=page.getByRole('group',{name:'ZZ302 預訂狀態',exact:true});
  await state.getByRole('button',{name:'已預訂',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'確認更新',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(state.getByRole('button',{name:'已預訂',exact:true})).toHaveAttribute('aria-pressed','true');
  await nav(`/trip/${tripB}/activity`);const latest=page.locator('.mates-operation').first();await expect(latest).toContainText('狀態：待確認 → 已預訂');await expect(latest).not.toContainText('負責人：');await expect(page.getByText(/未填 →/)).toHaveCount(0);await page.getByRole('button',{name:'復原我的變更',exact:true}).first().click();await page.getByRole('dialog').getByRole('button',{name:'確認更新',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  await nav(`/trip/${tripB}/wallet#shared-${booking.id}`);await expect(page.getByRole('group',{name:'ZZ302 預訂狀態',exact:true}).getByRole('button',{name:'待確認',exact:true})).toHaveAttribute('aria-pressed','true');await expect(assigned).toHaveValue(target.id);
  await page.getByText('新增獨立共同項目',{exact:true}).click();await page.getByRole('button',{name:'新增共享住宿',exact:true}).click();
  await page.getByLabel('住宿名稱',{exact:true}).fill('合成獨立集合住宿');await page.getByLabel('入住日期',{exact:true}).fill('2035-01-10');await page.getByLabel('退房日期',{exact:true}).fill('2035-01-12');
  await page.getByRole('button',{name:'預覽共享摘要',exact:true}).click();await page.getByRole('button',{name:'確認儲存',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByRole('heading',{name:'合成獨立集合住宿',exact:true})).toBeVisible();await expect(page.locator('details.travel-bookings').getByRole('heading',{name:'合成獨立集合住宿',exact:true})).toHaveCount(1);
  await nav(`/trip/${tripB}/wallet#shared-${booking.id}`);await page.locator(`#shared-${booking.id}`).getByRole('button',{name:'私人資料',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'編輯自己的私人資料',exact:true}).click();await page.getByRole('dialog').getByLabel('訂位代碼',{exact:true}).fill('SYNTHX');await page.getByRole('dialog').getByRole('button',{name:'儲存私人資料',exact:true}).click();
  await expect(page.getByRole('button',{name:'顯示票碼',exact:true})).toBeVisible();await expect(page.getByText('SYNTHX',{exact:true})).toHaveCount(0);await page.getByRole('button',{name:'顯示票碼',exact:true}).click();await expect(page.getByText('SYNTHX',{exact:true})).toBeVisible();await page.getByRole('button',{name:'隱藏票碼',exact:true}).click();await expect(page.getByText('SYNTHX',{exact:true})).toHaveCount(0);await page.getByRole('dialog').getByRole('button',{name:'關閉',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  // Completed-trip rendering is a labeled projection test; it does not bypass lifecycle settlement rules.
  await context.route('**/rest/v1/trips?*',async route=>{const response=await route.fetch();const json=await response.json();const completed=t=>({...t,manual_lifecycle:'completed',lifecycle:'completed'});await route.fulfill({response,json:Array.isArray(json)?json.map(completed):completed(json)});});
  await nav(`/trip/${tripB}`);await expect(page.getByText('旅程已結束，回味沿途風景',{exact:true})).toBeVisible();await context.unroute('**/rest/v1/trips?*');
  if(width===390){
   await nav(`/trip/${tripB}/expense`);const add=page.getByRole('button',{name:'新增支出',exact:true});await add.click();await expect(page.getByRole('dialog')).toBeVisible();
   await page.setViewportSize({width,height:430});const entry=page.getByRole('dialog').getByLabel('項目內容',{exact:true});await entry.fill('合成鍵盤視窗檢查');await entry.focus();await page.keyboard.press('Tab');
   const save=page.getByRole('dialog').getByRole('button',{name:'儲存',exact:true});await save.scrollIntoViewIfNeeded();
   assert.ok(await save.evaluate(n=>{const r=n.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return r.bottom<=innerHeight && n.contains(hit);}),'keyboard-sized viewport covers save');
   await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);await expect(add).toBeFocused();await page.setViewportSize({width,height:844});
  }
  // Tidy read failures remain errors with a retry, never a false empty count.
  let fail=true;await context.route('**/rpc/app_mates_tidy_preview_v2',route=>fail?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'synthetic read failure'})}):route.continue());
  await nav(`/trip/${tripA}/wallet`);await expect(page.getByRole('alert').filter({hasText:'無法讀取待整理項目'})).toBeVisible();fail=false;
  await page.getByRole('button',{name:'重試讀取待整理項目',exact:true}).click();await expect(page.getByRole('button',{name:'整理既有航班與住宿（3 筆）',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'整理既有航班與住宿（3 筆）',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  // Loading and empty states use controlled transport only; domain writes above are real u RPCs.
  let release;const gate=new Promise(r=>release=r);
  await context.route('**/rpc/app_mates_read',async route=>{await gate;return route.continue();});
  await page.goto(origin+`/trip/${tripB}/mates`,{waitUntil:'domcontentloaded'});await ready(false);await expect(page.getByRole('status').filter({hasText:'載入共同行程'})).toBeVisible();release();await expect(page.getByText('本趟旅伴（3）',{exact:true})).toBeVisible();await context.unroute('**/rpc/app_mates_read');
  await context.route('**/rpc/app_mates_read',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({...shared,items:[],history:[],invites:[]})}));
  await nav(`/trip/${tripB}/mates`);await expect(page.getByText('新增航班或住宿後，可在票夾指派負責人。',{exact:true})).toBeVisible();await context.unroute('**/rpc/app_mates_read');
  // Long visible copy stays in its card and doesn't change identity or permissions.
  await context.route('**/rpc/app_mates_read',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({...shared,participants:shared.participants.map(p=>({...p,nickname:'合成長名字'.repeat(20)})),items:[...shared.items.map(i=>({...i,summary:{...i.summary,name:'合成長標題'.repeat(20)}})),{...shared.items.find(i=>i.kind==='lodging'),id:'long-standalone',source_id:null,summary:{name:'合成長標題'.repeat(20),check_in:'2035-01-10',check_out:'2035-01-12',address:'合成長地址'.repeat(50)}}]})}));
  await nav(`/trip/${tripB}/wallet`);await layout(`${width}/long-text-wallet`);await context.unroute('**/rpc/app_mates_read');
  registrations.push({width,checks:'real-new-trip-cancel-create-empty; delete-blocked-by-existing-FK-honest-error,planner-without-admin-invite-revoke,loading-cover-link,date-return,legacy-hash-return,tool-registration-cleanup,real-reassign-status-undo-standalone-private-reveal-self-only,tidy-retry-cancel,completed-loading-empty-long-copy-keyboard-focus'});
  await context.close();
  for(const [account,permitted]of [[1,true],[3,false]]){
   await create({width,height:width===390?844:900},'sky');await login(account);await nav(`/trip/${tripB}/mates`);
   if(permitted){await expect(page.getByText('本趟旅伴（3）',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'建立單次邀請連結',exact:true})).toHaveCount(0);await expect(page.getByText('管理同行成員與資格',{exact:true})).toHaveCount(0);await nav(`/trip/${tripB}/wallet#shared-${booking.id}`);await expect(page.locator(`#shared-${booking.id}`).getByRole('button',{name:'私人資料',exact:true})).toHaveCount(0);await expect(page.getByText('SYNTHX',{exact:true})).toHaveCount(0);}
   else {await expect(page.getByText('群組分享・僅供瀏覽',{exact:true})).toBeVisible();await expect(page.getByRole('link',{name:'返回首頁',exact:true})).toBeVisible();await expect(page.getByLabel('主要安排者')).toHaveCount(0);await expect(page.getByRole('button',{name:'建立單次邀請連結',exact:true})).toHaveCount(0);
    const denied=await page.evaluate(async({api,key:anonKey,trip})=>{const key=Object.keys(localStorage).find(k=>k.endsWith('-auth-token'));const auth=JSON.parse(localStorage.getItem(key));const r=await fetch(api+'/rest/v1/rpc/app_mates_read',{method:'POST',headers:{apikey:anonKey,Authorization:'Bearer '+auth.access_token,'Content-Type':'application/json'},body:JSON.stringify({p_trip:trip})});return r.status;},{api:s.API_URL,key:s.ANON_KEY,trip:tripB});assert.equal(denied,403);
   }
   await context.close();
  }
 }
 assert.deepEqual(errors,[]);if(existsSync(out+'/failure.png'))unlinkSync(out+'/failure.png');writeFileSync(out+'/results.json',JSON.stringify({complete:true,layoutCriteriaVersion:3,mode,requestedWidth,requestedTheme,results,registrations,errors,notes:'Loading/error/empty/long text use explicit transport gates; normal pages, identities, claim/undo/tidy/vote/expense acceptance use real u data in uiux-after.mjs.'},null,2));
 console.log(`PASS UIUX_SMOKE pages=${results.length} deep=${registrations.length} identity=${mode==='deep'||mode==='all'?4:0} errors=0`);
}catch(e){console.error('FAIL '+step+' '+String(e.message).replaceAll(credentials.password,'[redacted]'));console.error(JSON.stringify(errors));await page?.screenshot({path:out+'/failure.png'});process.exitCode=1;}
finally{await context?.close();await browser.close();if(mode==='all' || mode==='deep')await seedUiux(s);}
