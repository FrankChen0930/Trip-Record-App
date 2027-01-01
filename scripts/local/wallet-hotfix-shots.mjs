/** Real local Supabase + Chromium wallet regression. Owns disposable p / 3200 only.
 * Run with sg docker -c 'node scripts/local/wallet-hotfix-shots.mjs --layer p ...'.
 * --stage before --app-root /tmp/<base-worktree> collects failures without failing exit.
 * Zoom = reduced CSS viewport (floor(width / zoom)) + deviceScaleFactor = zoom.
 * All 216 combinations measured; only 24 representative PNGs per stage.
 */
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {chromium,expect} from '@playwright/test';
import {guard,instance,prepareWorkdir,run,sql,root} from './common.mjs';
import {perfTarget} from './perf-sql.mjs';
import {fixture,literal as q,rpc,storageKey} from './verify-support.mjs';

const args=process.argv.slice(2),arg=(name,fallback)=>args.includes(name)?args[args.indexOf(name)+1]:fallback;
if(args.includes('--serve-root')) {
 process.chdir(resolve(arg('--serve-root',root)));
 const {app}=await import('./local-app.mjs');
 await app({layer:'p',port:3200});
} else {
 assert.equal(arg('--layer'),'p','explicit --layer p required');guard();
 const stage=arg('--stage','after');assert.ok(['before','after'].includes(stage));
 const output=resolve(arg('--output','/home/frank/trip-record-handoffs/wallet-hotfix/run-20261230'));
 const appRoot=resolve(arg('--app-root',root)),origin='http://127.0.0.1:3200';
 const widths=[360,390,430,768,1024,1280,1440,1920],zooms=[1,1.25,1.5],themes=['sky','postcard','aurora'];
 let app,browser,owned=false,appLog='';const results=[],runtimeErrors=[],functionalChecks=[];
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 const layer=command=>run(process.execPath,['scripts/local/perf-layer.mjs','--layer','p',command],{timeout:900000});
 const disk=()=>{const r=spawnSync('df',['-B1','--output=avail','/mnt/d'],{encoding:'utf8'});assert.equal(r.status,0);assert.ok(Number(r.stdout.trim().split('\n').at(-1))>=50*1024**3,'disk reserve < 50 GiB');};
 async function stopApp(){if(!app)return;const done=new Promise(r=>app.once('exit',r));app.kill('SIGTERM');await Promise.race([done,pause(15000)]);if(app.exitCode===null){app.kill('SIGKILL');await done;}}
 try {
  disk();mkdirSync(join(output,stage),{recursive:true});
  if(!existsSync(join(instance('p').directory,'supabase/config.toml')))prepareWorkdir('p',3200);
  owned=true;layer('teardown');layer('up');console.log('PASS fresh disposable p');
  const s=perfTarget(),db=text=>sql(s.DB_URL,text),f=await fixture(s,'p');
  // Reuse existing installation SQL unchanged, as unified-demo does. No remote services.
  db(`update app_import.state set enabled=false;begin;select set_config('app_upgrade.owner_user_id',${q(f.owner.user)},true);${readFileSync(join(root,'supabase/production/legacy_bridge.sql'),'utf8')}commit;`);
  for(const name of ['01_ai_connect','02_ai_confirmations','03_ai_drafts','04_ai_create','05_ai_expense','06_travel_mates','07_unified_ai'])db(readFileSync(join(root,'supabase/production/ai',name+'.sql'),'utf8'));
  const stay=randomUUID(),flight1=randomUUID(),flight2=randomUUID();
  const hotel='The Grand Riverside Harbourview Residence & Executive Suites Seoul Myeongdong';
  db(`begin;update trips set name='合成票夾版面驗證',start_date='2035-01-16',end_date='2035-01-20',organizer_member_id=${q(f.owner.member)} where id=${q(f.trip)};
   update trip_members set nickname='合成旅主' where id=${q(f.owner.member)};update trip_members set nickname='合成旅伴' where id=${q(f.member.member)};
   insert into flight_segments(id,trip_id,flight_no,dep_airport,dep_terminal,arr_airport,arr_terminal,dep_local,arr_local,dep_tz,arr_tz,created_by) values
   (${q(flight1)},${q(f.trip)},'ZZ101','TPE','1','ICN','2','2035-01-16 09:00','2035-01-16 12:30','Asia/Taipei','Asia/Seoul',${q(f.owner.member)}),
   (${q(flight2)},${q(f.trip)},'ZZ102','ICN','2','TPE','1','2035-01-20 17:00','2035-01-20 18:30','Asia/Seoul','Asia/Taipei',${q(f.owner.member)});
   insert into flight_segment_passengers(segment_id,member_id) values (${q(flight1)},${q(f.owner.member)}),(${q(flight2)},${q(f.owner.member)}),(${q(flight1)},${q(f.member.member)}),(${q(flight2)},${q(f.member.member)});
   insert into lodging_stays(id,trip_id,name,address,check_in_local,check_out_local,tz) values(${q(stay)},${q(f.trip)},${q(hotel)},'123 Grand Riverside Boulevard, Executive Residence Building, Myeongdong Jung District, Seoul, Republic of Korea','2035-01-16 15:00','2035-01-20 11:00','Asia/Seoul');
   insert into lodging_stay_members(stay_id,member_id) values(${q(stay)},${q(f.owner.member)}),(${q(stay)},${q(f.member.member)});commit;`);
  for(const name of ['08_shared_bookings','09_mates_tidy_fix'])db(readFileSync(join(root,'supabase/production/ai',name+'.sql'),'utf8'));
  db("notify pgrst,'reload schema'");
  app=spawn(process.execPath,[resolve('scripts/local/wallet-hotfix-shots.mjs'),'--serve-root',appRoot],{stdio:['ignore','pipe','pipe']});
  for(const stream of [app.stdout,app.stderr])stream.on('data',c=>{appLog=(appLog+c).slice(-6000);});
  let ready=false;for(let i=0;i<180;i++){if(app.exitCode!==null)throw new Error('local app exited');try{const r=await fetch(origin+'/login');if(r.ok){ready=true;break;}}catch{}await pause(1000);}assert.ok(ready,'app startup timeout');
  browser=await chromium.launch({headless:true,env:{...process.env,LD_LIBRARY_PATH:'/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu',FONTCONFIG_FILE:'/home/frank/.local/share/trip-record-pwlibs/fonts.conf'}});
  const rpcOk=async(actor,name,body)=>{const r=await rpc(s,actor,name,body);assert.equal(r.status,200,name);return r.json();};
  for(const state of ['owner-before-tidy','owner-after-tidy','mate-after-tidy']) {
   if(state==='owner-after-tidy') {
    // Exercise actual preview + confirmation UI, then use fresh sessions for the matrix.
    const context=await browser.newContext();await context.addInitScript(({key,session})=>localStorage.setItem(key,JSON.stringify(session)),{key:storageKey(s.API_URL),session:f.owner.session});
    const page=await context.newPage();await page.goto(origin+`/trip/${f.trip}/wallet`);
    await page.getByRole('button',{name:'整理既有航班與住宿（3 筆）',exact:true}).click({timeout:60000});
    await page.getByRole('dialog').getByRole('button',{name:'確認整理全部摘要',exact:true}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0,{timeout:30000});
    await expect(page.getByText('已整理 2 班航班、1 間住宿',{exact:true})).toBeVisible();await context.close();
    const snap=await rpcOk(f.owner,'app_mates_read',{p_trip:f.trip});assert.ok(snap,'shared summary available');
   }
   const actor=state.startsWith('mate')?f.member:f.owner;
   // Context per zoom (real DPR), one page at a time. Session never written to artifacts.
   for(const zoom of zooms) {
    const context=await browser.newContext({deviceScaleFactor:zoom,reducedMotion:'reduce',viewport:{width:390,height:900}});
    await context.addInitScript(({key,session})=>{localStorage.setItem(key,JSON.stringify(session));localStorage.setItem('app-theme','sky');},{key:storageKey(s.API_URL),session:actor.session});
    const page=await context.newPage();page.on('pageerror',e=>runtimeErrors.push(e.message));
    await page.route('**/*',route=>{const u=new URL(route.request().url());return [origin,s.API_URL].includes(u.origin)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();});
    await page.goto(origin+`/trip/${f.trip}/wallet`,{waitUntil:'domcontentloaded',timeout:60000});
    await expect(page.getByRole('heading',{name:'🏨 '+hotel,exact:true})).toBeVisible({timeout:60000});
    await expect(page.getByText('確認待整理項目中…',{exact:true})).toHaveCount(0,{timeout:60000});
    if(state!=='owner-before-tidy')await expect(page.locator('.mates-card')).toHaveCount(3);
    await page.evaluate(()=>document.fonts.ready);
    for(const width of widths)for(const theme of themes) {
     disk();await page.setViewportSize({width:Math.floor(width/zoom),height:Math.floor(1000/zoom)});
     await page.evaluate(t=>{document.documentElement.dataset.appTheme=t;localStorage.setItem('app-theme',t);window.dispatchEvent(new Event('app-theme-change'));},theme);
     await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
     const checks=await page.evaluate(({hotel})=>{
      const checks=[];const add=(name,ok,detail='')=>checks.push({name,ok,...(!ok?{detail}: {})});
      const contentWidth=el=>{const c=getComputedStyle(el);return el.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight);};
      const cards=[...document.querySelectorAll('.travel-booking-grid > .ui-panel')];add('three-booking-cards',cards.length===3,String(cards.length));
      const order=cards.map(card=>card.querySelector('h3')?.textContent.trim());
      add('chronological-card-order',JSON.stringify(order)===JSON.stringify(['ZZ101',hotel,'ZZ102']),JSON.stringify(order));
      for(const flight of cards.filter(card=>card.classList.contains('travel-boarding'))) {
       const cities=[...flight.querySelectorAll('.travel-airports > div > small:not(.travel-terminal)')].map(el=>el.textContent.trim());
       const expected=flight.querySelector('h3')?.textContent.trim()==='ZZ101'?['台北／桃園','首爾／仁川']:['首爾／仁川','台北／桃園'];
       add('iata-airport-cities',JSON.stringify(cities)===JSON.stringify(expected),JSON.stringify(cities));
      }
      cards.forEach((card,i)=>{
       const shared=card.closest('.mates-card'),grid=card.parentElement,columns=getComputedStyle(grid).gridTemplateColumns.split(' ').length;
       const available=shared?contentWidth(shared):(contentWidth(grid)-(columns-1)*parseFloat(getComputedStyle(grid).columnGap))/columns;
       add(`card-${i}-fills-parent`,card.getBoundingClientRect().width>=available*.9,`${card.getBoundingClientRect().width.toFixed(1)} / ${available.toFixed(1)}`);
       for(const el of [card,...card.querySelectorAll('*')])if(el.clientWidth>0)add(`card-${i}-no-overflow-${el.tagName}.${el.className.baseVal??el.className}`,el.scrollWidth<=el.clientWidth+1,`${el.scrollWidth} > ${el.clientWidth}`);
       for(const el of card.querySelectorAll('.travel-airports strong,.travel-airports b,.travel-terminal,.travel-token')) {
        const range=document.createRange();range.selectNodeContents(el);const rects=[...range.getClientRects()];
        add(`card-${i}-atomic-${el.textContent.trim()}`,new Set(rects.map(r=>Math.round(r.top))).size<=1,JSON.stringify(rects.map(r=>({x:r.x,y:r.y,width:r.width,height:r.height}))));
       }
       if(shared)for(const el of [shared,...shared.querySelectorAll('*')])if(el.clientWidth>0)add(`shared-${i}-no-overflow-${el.tagName}.${el.className.baseVal??el.className}`,el.scrollWidth<=el.clientWidth+1,`${el.scrollWidth} > ${el.clientWidth}`);
       const route=card.querySelector('.travel-airports');if(route){const boxes=[...route.children].map(el=>el.getBoundingClientRect());add(`card-${i}-route-no-overlap`,boxes.every((a,i)=>boxes.slice(i+1).every(b=>a.right<=b.left+1||b.right<=a.left+1||a.bottom<=b.top+1||b.bottom<=a.top+1)));}
       const name=card.querySelector('.travel-stay-head h3');if(name){const c=getComputedStyle(name),lh=parseFloat(c.lineHeight)||parseFloat(c.fontSize)*1.5;add('hotel-fewer-than-six-lines',name.getBoundingClientRect().height<lh*6,`${name.clientHeight} / ${lh}`);add('hotel-readable-width',name.clientWidth>contentWidth(card)*.4,`${name.clientWidth} / ${contentWidth(card)}`);}
       add(`card-${i}-no-clipping`,[card,...card.querySelectorAll('*:not(svg):not(svg *)')].every(el=>!['hidden','clip'].includes(getComputedStyle(el).overflowX)&&getComputedStyle(el).textOverflow!=='ellipsis'));
      });
      for(const grid of document.querySelectorAll('.travel-booking-grid,.mates-grid'))if(grid.children.length && grid.getClientRects().length)add('at-most-two-columns',getComputedStyle(grid).gridTemplateColumns.split(' ').length<=2);
      add('page-no-horizontal-overflow',document.documentElement.scrollWidth<=innerWidth+1,`${document.documentElement.scrollWidth} / ${innerWidth}`);
      add('empty-ticket-section-absent',!document.querySelector('[data-testid="travel-wallet"]'));
      add('single-add-menu',[...document.querySelectorAll('summary')].filter(el=>el.textContent.trim().startsWith('新增')).length===1);
      const booking=document.querySelector('.travel-bookings'),entry=document.querySelector('.travel-add');add('bookings-before-add',!!booking&&!!entry&&!!(booking.compareDocumentPosition(entry)&Node.DOCUMENT_POSITION_FOLLOWING));
      return checks;
     },{hotel});
     results.push({state,width,zoom,theme,checks});
     const shot=(zoom===1&&[390,1440].includes(width))||(theme==='sky'&&((width===1280&&zoom===1.5)||(width===360&&zoom===1.25)));
     if(shot)await page.screenshot({path:join(output,stage,`${state}-${theme}-${width}-zoom${zoom*100}.png`),fullPage:true,animations:'disabled',style:'.btm-tabs{position:static!important;margin-top:24px!important}'});
    }
    if(stage==='after' && state==='owner-after-tidy' && zoom===1) {
     const menu=page.locator('summary').filter({hasText:/^新增$/});await expect(menu).toHaveCount(1);await menu.click();
     for(const name of ['新增航班','新增住宿','新增交通','新增票券','新增共享航班','新增共享住宿']) {
      await page.getByRole('button',{name,exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();functionalChecks.push(name+' form reachable');
     }
     await menu.click();await page.locator('summary').filter({hasText:/^篩選/}).click();
     await page.getByLabel('篩選類別').selectOption('ticket');await expect(page.getByTestId('travel-wallet')).toContainText('沒有符合條件的票券');
     await page.getByLabel('篩選類別').selectOption('');await expect(page.getByTestId('travel-wallet')).toHaveCount(0);functionalChecks.push('active empty filter retained; cleared empty section hidden');
     const assignee=page.getByRole('combobox',{name:'ZZ101 負責人',exact:true});
     const confirm=async()=>{await page.getByRole('dialog').getByRole('button',{name:'確認更新',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);};
     const undo=async()=>{
      await page.goto(origin+`/trip/${f.trip}/activity`);
      await page.locator('.mates-diff').filter({hasText:'ZZ101'}).getByRole('button',{name:'復原我的變更',exact:true}).first().click();await confirm();
      await page.goto(origin+`/trip/${f.trip}/wallet`);await expect(page.locator('.mates-card')).toHaveCount(3);
     };
     await assignee.selectOption(f.member.member);await confirm();await expect(assignee).toHaveValue(f.member.member);await undo();await expect(assignee).toHaveValue('');functionalChecks.push('assignee update and activity undo');
     const status=page.getByRole('group',{name:'ZZ101 預訂狀態',exact:true});await status.getByRole('button',{name:'已預訂',exact:true}).click();await confirm();await expect(status.getByRole('button',{name:'已預訂',exact:true})).toHaveAttribute('aria-pressed','true');await undo();await expect(status.getByRole('button',{name:'待確認',exact:true})).toHaveAttribute('aria-pressed','true');functionalChecks.push('booking status update and activity undo');
     await page.locator('.mates-card').filter({has:page.getByRole('heading',{name:'ZZ101 TPE → ICN',exact:true})}).getByRole('button',{name:'編輯航班',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();functionalChecks.push('source booking edit');
    }
    await context.close();
   }
   console.log(`PASS measured ${state} (72 combinations)`);
  }
  assert.deepEqual(runtimeErrors,[],'browser runtime errors');
 } catch(error) {
  // Do not print local tokens, database URLs, sessions, or raw SQL errors.
  console.error('FAIL wallet verification: '+String(error.message).replace(/eyJ[\w.-]+/g,'<token>').slice(0,500));process.exitCode=1;
 } finally {
  if(browser)await browser.close();await stopApp();
  if(owned)try{layer('teardown');console.log('PASS teardown p only');}catch{console.error('FAIL teardown p');process.exitCode=1;}
  const failed=results.flatMap(r=>r.checks.filter(c=>!c.ok).map(c=>({state:r.state,width:r.width,zoom:r.zoom,theme:r.theme,...c})));
  writeFileSync(join(output,`checks-${stage}.json`),JSON.stringify({stage,zoomMethod:'CSS viewport floor(width / zoom), deviceScaleFactor zoom; no CSS transform',combinations:results.length,assertions:results.reduce((n,r)=>n+r.checks.length,0),failures:failed.length,runtimeErrors,functionalChecks,results},null,2));
  console.log(`${stage}: ${results.length} combinations, ${failed.length} failing checks`);if(stage==='after'&&(failed.length||results.length!==216))process.exitCode=1;
 }
}
