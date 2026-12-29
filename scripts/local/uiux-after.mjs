/** Stage 2 UI evidence using the baseline names and measurements; real local u data. */
import assert from 'node:assert/strict';
import { mkdirSync,writeFileSync,readFileSync,existsSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { chromium,expect as pwExpect } from '@playwright/test';
import { status,guard } from './common.mjs';
import { readCredentials } from './seed-data.mjs';
import { instance } from './common.mjs';
import { accounts,seedUiux,tripA,tripB } from './uiux-seed.mjs';
import { disk } from './uiux-env.mjs';
const expect=pwExpect.configure({timeout:60000});
const directory=resolve(process.argv[2]??'/home/frank/trip-record-handoffs/uiux-simplify/run-20261230/after');
guard();disk();mkdirSync(directory,{recursive:true});
const s=status('u'),origin='http://localhost:3300';
const credentials=readCredentials('u',instance('u').directory);
const onlyWidth=process.argv[3]?Number(process.argv[3]):null;assert.ok(onlyWidth===null || [390,1440].includes(onlyWidth));
const browser=await chromium.launch({headless:true}),metrics=[],errors=[],responses=[];
let step='start',debugPage;const authEvents=[];
try {
for(const viewport of [{width:390,height:844},{width:1440,height:900}].filter(v=>!onlyWidth || v.width===onlyWidth)) {
 await seedUiux(s);
 const context=await browser.newContext({viewport,reducedMotion:'reduce'});
 await context.route('**/*',route=>{
  const url=new URL(route.request().url());
  return [origin,s.API_URL].includes(url.origin)||['data:','blob:'].includes(url.protocol)?route.continue():route.abort();
 });
 await context.addInitScript(()=>{
  localStorage.setItem('app-theme','sky');
  const update=fn=>{if(sessionStorage.getItem('measure')){const v=JSON.parse(sessionStorage.getItem('measure'));fn(v);sessionStorage.setItem('measure',JSON.stringify(v));}};
  document.addEventListener('click',()=>update(v=>v.clicks++),true);
  const positions=new WeakMap();let previous=0;
  document.addEventListener('scroll',event=>{
   const node=event.target;
   const top=node===document?window.scrollY:node.scrollTop;
   const before=node===document?previous:positions.get(node)??0;
   update(v=>v.scroll+=Math.abs(top-before));
   if(node===document)previous=top;else positions.set(node,top);
  },true);
 });
 const page=await context.newPage();debugPage=page;
 page.on('response',r=>{const u=new URL(r.url());if(u.pathname.startsWith('/auth/v1/'))authEvents.push({path:u.pathname,status:r.status()});});
 page.on('pageerror',e=>errors.push({viewport:viewport.width,step,message:e.message}));
 page.on('response',r=>{const u=new URL(r.url());if(u.origin===s.API_URL && u.pathname.includes('/rpc/'))responses.push({viewport:viewport.width,step,path:u.pathname,status:r.status()});});
 const ready=async()=>{
  await expect(page.getByText('確認登入狀態中…',{exact:true})).toHaveCount(0,{timeout:60000});
  await expect(page.getByRole('heading').first()).toBeVisible({timeout:60000});
  await page.waitForLoadState('networkidle',{timeout:30000});
  await expect(page.getByText('載入成員名冊中…',{exact:true})).toHaveCount(0,{timeout:60000});
  await expect(page.getByText('確認待整理項目中…',{exact:true})).toHaveCount(0,{timeout:60000});
  await page.evaluate(()=>document.fonts.ready);
 };
 const nav=async(path)=>{await page.goto(origin+path,{waitUntil:'domcontentloaded',timeout:60000});await ready();};
 const shot=async(name)=>{
  step=name;disk();await page.evaluate(()=>document.fonts.ready);
  const body=await page.locator('body').innerText();assert.ok(!body.includes(credentials.password));assert.doesNotMatch(body,/eyJ[A-Za-z0-9_-]{20}|postgresql:\/\//);
  await page.screenshot({path:join(directory,`${name}-${viewport.width}x${viewport.height}.png`),animations:'disabled'});
  console.log('SHOT '+name+' '+viewport.width);
 };
 const trip=async(which=tripB)=>{await nav('/trip/'+which);await expect(page.getByRole('heading',{name:'一起安排這趟旅程',exact:true})).toHaveCount(0);await expect(page.locator('.detail-days')).toBeVisible();await expect(page.getByRole('heading',{name:'今日足跡',exact:true})).toBeVisible();await page.evaluate(()=>scrollTo(0,0));};
 const startMeasure=async(name,which=tripB)=>{
  step=name;await trip(which);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await page.evaluate(()=>sessionStorage.setItem('measure',JSON.stringify({clicks:0,scroll:0})));
 };
 const endMeasure=async(name,result='completed')=>{
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const v=await page.evaluate(()=>{const v=JSON.parse(sessionStorage.getItem('measure'));sessionStorage.removeItem('measure');return v;});
  const row={viewport:`${viewport.width}x${viewport.height}`,task:name,after_clicks:v.clicks,after_scroll_px:Math.round(v.scroll),result};metrics.push(row);console.log('MEASURE '+JSON.stringify(row));
 };
 // Capture blank login, then actually log in with local Email/password controls.
 await nav('/login');await expect(page.getByRole('button',{name:'本機登入',exact:true})).toBeVisible();await shot('login');
 await page.getByLabel('合成帳號信箱').fill(credentials.accounts[0]);await page.getByLabel('本次本機密碼').fill(credentials.password);await page.getByRole('button',{name:'本機登入',exact:true}).click();
 await expect(page.getByRole('link',{name:'進入首頁',exact:true})).toBeVisible();await page.getByRole('link',{name:'進入首頁',exact:true}).click();await page.waitForURL(origin+'/',{timeout:60000});await ready();
 await expect(page.getByText('合成首爾行（出發前）',{exact:true}).first()).toBeVisible();await shot('home');
 await trip(tripA);await expect(page.getByText('6 天後出發',{exact:true}).first()).toBeVisible();await shot('trip-a');
 await nav('/trip/'+tripA+'/wallet');await page.locator('details.travel-bookings').scrollIntoViewIfNeeded();await shot('wallet-a-bookings');
 await trip();await expect(page.getByText('旅行中・Day 2 / 5',{exact:true})).toBeVisible();await shot('trip-b');
 for(const [which,name]of [[tripA,'a'],[tripB,'b']]) {
  await startMeasure('date-strip-first-stop-'+name,which);
  await page.locator('.detail-days').scrollIntoViewIfNeeded();
  await page.locator('.detail-timeline').getByText(which===tripA?'合成首爾公園散步':'合成海岸第一站',{exact:true}).first().scrollIntoViewIfNeeded();
  await endMeasure('date-strip-first-stop-'+name);
 }
 await startMeasure('open-ticket');await page.getByRole('link',{name:'開票夾',exact:true}).click();await expect(page).toHaveURL(/\/wallet$/);await ready();
 await expect(page.getByText('合成海岸展覽門票',{exact:true}).first()).toBeVisible();await shot('wallet');
 // Ticket card opens private detail via its explicit action.
 const details=page.getByRole('button',{name:'合成海岸展覽門票 查看詳情',exact:true});
 await details.first().click();await expect(page.getByRole('dialog')).toBeVisible();await endMeasure('open-ticket');
 await page.getByRole('dialog').getByRole('button',{name:'關閉',exact:true}).click();
 await trip();await page.getByRole('link',{name:/旅伴管理 ·/}).click();await expect(page).toHaveURL(origin+'/trip/'+tripB+'/mates');await ready();await expect(page.getByText('本趟旅伴（3）',{exact:true})).toBeVisible();await shot('mates');await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await shot('mates-bottom');
 await startMeasure('claim-item');await page.getByRole('link',{name:'開票夾',exact:true}).click();await expect(page).toHaveURL(origin+'/trip/'+tripB+'/wallet');await ready();
 const assignee=page.getByRole('combobox',{name:'ZZ302 負責人',exact:true});
 await assignee.scrollIntoViewIfNeeded();await assignee.selectOption({label:'合成旅主（我）'});
 await page.evaluate(()=>{const v=JSON.parse(sessionStorage.getItem('measure'));v.clicks++;sessionStorage.setItem('measure',JSON.stringify(v));});
 await page.getByRole('dialog').getByRole('button',{name:'確認更新',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(assignee).toHaveValue((await accounts(s))[0].member);await endMeasure('claim-item');await page.locator('details.travel-bookings').scrollIntoViewIfNeeded();await shot('wallet-b-bookings');
 await nav('/trip/'+tripB+'/activity');await expect(page.getByRole('button',{name:'復原我的變更'}).first()).toBeVisible();await shot('activity');
 await page.getByRole('button',{name:'復原我的變更'}).first().click();await page.getByRole('dialog').getByRole('button',{name:'確認更新',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
 await startMeasure('invite-friend');
 await page.getByRole('link',{name:/旅伴管理 ·/}).click();await expect(page).toHaveURL(/\/mates$/);await ready();await page.getByText('邀請新旅伴',{exact:true}).click();
 await page.getByRole('button',{name:'建立單次邀請連結',exact:true}).click();await expect(page.getByTestId('one-time-link')).toBeVisible();await endMeasure('invite-friend');
 const invitation=await page.getByTestId('one-time-link').innerText();
 // Public landing only; never sends an invitation or joins an external account.
 await nav(new URL(invitation).pathname);await shot('invite');
 await startMeasure('tidy',tripA);await page.getByRole('link',{name:'開票夾',exact:true}).click();await expect(page).toHaveURL(/\/wallet$/);await ready();await page.getByRole('button',{name:'整理既有航班與住宿（3 筆）',exact:true}).click();
 await expect(page.getByRole('dialog').getByText(/以下 3 筆公開資訊/)).toBeVisible();await shot('tidy');
 await page.getByRole('dialog').getByRole('button',{name:'確認整理全部摘要',exact:true}).click();
 await expect(page.getByRole('dialog')).toHaveCount(0,{timeout:30000});await expect(page.getByRole('heading',{name:/^ZZ101/})).toBeVisible();await expect(page.getByRole('button',{name:/整理既有航班與住宿（/})).toHaveCount(0);await endMeasure('tidy');
 await startMeasure('vote-schedule');await page.getByRole('link',{name:'去投票',exact:true}).click();await expect(page).toHaveURL(/\/plan#vote$/);await ready();
 const candidate=page.locator('.plan-candidate').filter({hasText:'合成海岸觀景台'});await expect(candidate).toBeVisible();await shot('planning');
 await candidate.getByRole('radio',{name:'想去',exact:true}).click();await expect(candidate.getByRole('radio',{name:'想去',exact:true})).toHaveAttribute('aria-checked','true');
 await candidate.getByRole('button',{name:'安排至此方案：排入',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:/Day 3/}).click();await page.getByRole('dialog').getByRole('button',{name:'下午 15:00',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:'確認排入',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByText('已排入 Day 3 15:00',{exact:true})).toBeVisible();await endMeasure('vote-schedule');
 await startMeasure('add-expense');await page.getByRole('link',{name:'記一筆',exact:true}).click();await expect(page).toHaveURL(/\/expense(?:\?|$)/);await ready();
 await expect(page.getByRole('dialog')).toBeVisible();await shot('expense');
 await page.getByRole('dialog').getByLabel('金額 (TWD)',{exact:true}).click();await page.getByRole('dialog').getByLabel('金額 (TWD)',{exact:true}).fill('120');
 await page.getByRole('dialog').getByLabel('項目內容',{exact:true}).click();await page.getByRole('dialog').getByLabel('項目內容',{exact:true}).fill('合成操作量測點心');
 await page.getByRole('dialog').getByRole('button',{name:'儲存',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByText('合成操作量測點心',{exact:true})).toBeVisible();await endMeasure('add-expense');
 for(const [name,path]of [['photos',`/trip/${tripB}/photos`],['journal',`/trip/${tripB}/journal`],['settings',`/trip/${tripB}/settings`],['connections','/settings/connections'],['groups','/groups'],['memo',`/trip/${tripB}/memo`],['recycle',`/trip/${tripB}/recycle`],['members','/members'],['import',`/trip/${tripB}/import`]]) {await nav(path);await shot(name);}
 await context.close();
}
assert.deepEqual(errors,[],'browser page errors');
const previous=onlyWidth && existsSync(join(directory,'measurements.json'))?JSON.parse(readFileSync(join(directory,'measurements.json'),'utf8')):{metrics:[],responses:[]};
const combined=onlyWidth?[...previous.metrics.filter(m=>!m.viewport.startsWith(String(onlyWidth)+'x')),...metrics]:metrics;
writeFileSync(join(directory,'measurements.json'),JSON.stringify({baseline:'Stage 2 UI on synthetic u',origin,today:'2035-01-10',method:'Each task starts at trip home top with a fresh navigation. Count DOM clicks; selectOption counts as one selection. Typed characters excluded. Scroll is cumulative absolute document + inner scroll movement, including automatic focus/Playwright scroll. Ticket endpoint is the named synthetic ticket detail dialog in wallet. Navigation scroll reset excluded.',metrics:combined,responses:onlyWidth?[...previous.responses.filter(r=>r.viewport!==onlyWidth),...responses]:responses,errors},null,2));
console.log('PASS UIUX_AFTER '+metrics.length+' measurements; '+(onlyWidth?23:46)+' PNG; 0 pageerrors');
} catch(e) {console.error(JSON.stringify({errors,authEvents}));if(debugPage && !debugPage.isClosed())console.error(JSON.stringify(await debugPage.evaluate(async()=>({auth:Object.keys(localStorage).filter(k=>k.endsWith('-auth-token')).map(k=>({key:k,expiresAt:JSON.parse(localStorage.getItem(k)).expires_at,now:Math.floor(Date.now()/1000)})),locks:await navigator.locks?.query()}))));await debugPage?.screenshot({path:join(directory,'failure.png')});console.error('FAIL STEP '+step+': '+String(e.message).replaceAll(credentials.password,'[local password redacted]'));process.exitCode=1;}
finally {await browser.close();await seedUiux(s);}
