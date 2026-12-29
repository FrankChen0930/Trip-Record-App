// No Next server, dotenv, external requests or real credentials. Test the actual components
// with a synthetic transport; DB behavior is covered separately by PGlite and PG17.
import {createRequire} from 'node:module';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
const require=createRequire(import.meta.url),root=resolve(new URL('../../',import.meta.url).pathname);
const {webpack}=require('next/dist/compiled/webpack/webpack');
const {NormalModuleReplacementPlugin}=webpack;
const work=await mkdtemp(join(tmpdir(),'travel-mates-ui-')),fixture=join(root,'tests/fixtures/travel-mates-ui.tsx');
let server,browser;
try {
 const loader=join(work,'loader.cjs');
 await writeFile(loader,`const ts=require(${JSON.stringify(require.resolve('typescript'))});module.exports=function(source){return ts.transpileModule(source,{fileName:this.resourcePath,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText;};`);
 const ignoreCss=join(work,'css.cjs');await writeFile(ignoreCss,"module.exports=function(){return '';};");
 await new Promise((resolveBuild,reject)=>{
  const compiler=webpack({mode:'development',devtool:false,context:root,entry:fixture,output:{path:work,filename:'app.js'},
   resolve:{extensions:['.tsx','.ts','.js','.mjs'],alias:{'next/link':fixture,'@/features/auth/hooks/useSession':fixture,'@/features/management/hooks':fixture,'@':root}},
   module:{rules:[{test:/\.tsx?$/,exclude:/node_modules/,use:[loader]},{test:/\.css$/,use:[ignoreCss]}]},
   plugins:[new NormalModuleReplacementPlugin(/^\.\/api$/,resource=>{if(resource.context===join(root,'features/travel-mates'))resource.request=fixture;})],
  });
  compiler.run((error,stats)=>compiler.close(()=>error?reject(error):stats.hasErrors()?reject(new Error(stats.toString({all:false,errors:true}))):resolveBuild()));
 });
 const css=(await Promise.all(['node_modules/tailwindcss/preflight.css','app/globals.css','app/ui.css','features/travel-mates/mates.css'].map(p=>readFile(join(root,p),'utf8')))).join('\n').replace(/^@import.*$/gm,'');
 const js=await readFile(join(work,'app.js'));
 server=createServer((req,res)=>{res.setHeader('Cache-Control','no-store');if(req.url==='/app.js'){res.setHeader('Content-Type','text/javascript');res.end(js);}else{res.setHeader('Content-Type','text/html');res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0} ${css}</style><div id="root"></div><script src="/app.js"></script>`);}});
 await new Promise((r,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',r);});
 const origin=`http://127.0.0.1:${server.address().port}`;
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error('BROWSER_ERROR',e.message);});
 await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
 await page.goto(origin);await expect(page.getByRole('heading',{name:'一起安排這趟旅程'})).toBeVisible();
 const colors=[];await mkdir(join(root,'docs/launch/shots/shared-bookings'),{recursive:true});
 for(const theme of ['sky','postcard','aurora']){
  await page.evaluate(theme=>document.documentElement.dataset.appTheme=theme,theme);
  colors.push(await page.locator('.mates-card').first().evaluate(el=>getComputedStyle(el).color));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile horizontal overflow');
  assert.ok(await page.locator('.mates button, .mates select').evaluateAll(els=>els.every(el=>el.getBoundingClientRect().height>=44)),'44px touch controls');
  await page.screenshot({path:join(root,`docs/launch/shots/shared-bookings/${theme}-mobile.png`),fullPage:true});
 }
 assert.equal(new Set(colors).size,3);
 await page.getByRole('button',{name:'我來負責'}).first().click();
 await expect(page.getByRole('dialog')).toBeVisible();await page.getByRole('button',{name:'取消',exact:true}).click();
 assert.equal(await page.evaluate(()=>window.mutations),0);
 await page.getByRole('button',{name:'我來負責'}).first().click();await page.getByRole('button',{name:'確認更新',exact:true}).click();
 await expect(page.getByText('負責人：合成旅伴甲',{exact:true})).toBeVisible();assert.equal(await page.evaluate(()=>window.mutations),1);
 await page.getByText('貼上 AI 整理結果',{exact:true}).first().click();
 await page.getByLabel('整理結果',{exact:true}).fill('住宿｜合成旅店｜已預訂｜我負責');await page.getByRole('button',{name:'比對並預覽差異'}).click();
 await expect(page.getByRole('button',{name:'本人確認套用'})).toBeDisabled();
 await page.getByLabel('選擇原項目（同名，必須選擇）').selectOption('hotel-b');
 await expect(page.getByText('狀態：待確認 → 已預訂',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'本人確認套用'}).click();
 await expect(page.getByText('已確認整理結果，可在變更紀錄復原。')).toBeVisible();assert.equal(await page.evaluate(()=>window.mutations),2);
 await page.getByLabel('整理結果',{exact:true}).fill('住宿｜合成旅店｜已取消｜待指派');await page.getByRole('button',{name:'比對並預覽差異'}).click();
 await page.getByRole('button',{name:'切換合成帳號'}).click();
 await expect(page.getByRole('button',{name:'本人確認套用'})).toHaveCount(0);assert.equal(await page.evaluate(()=>window.mutations),2);
 await page.getByRole('button',{name:'新增共享住宿'}).click();
 await expect(page.getByRole('dialog').getByText(/僅本趟正式旅伴可見/)).toBeVisible();
 await page.getByLabel('住宿名稱',{exact:true}).fill('第三合成住宿');
 await page.getByLabel('入住日期',{exact:true}).fill('2035-01-16');await page.getByLabel('退房日期',{exact:true}).fill('2035-01-20');
 await page.getByLabel('公開介紹',{exact:true}).fill('付款 NT$ 5000，訂位 ABCDEF');
 await page.getByRole('button',{name:'預覽共享摘要'}).click();
 await expect(page.getByRole('alert')).toContainText('摘要不可包含');
 assert.equal(await page.evaluate(()=>window.mutations),2);
 await page.getByLabel('公開介紹',{exact:true}).fill('合成公開介紹');
 await page.getByLabel('網站介紹（HTTPS 公開飯店頁）',{exact:true}).fill('https://WWW.example.test');
 await page.getByRole('button',{name:'預覽共享摘要'}).click();
 await expect(page.getByRole('dialog').getByText('https://www.example.test/',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'確認儲存',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'取消',exact:true}).click();assert.equal(await page.evaluate(()=>window.mutations),2);
 // The actual proposal component previews changed public fields, cancels without domain writes,
 // confirms only after an App click, and clears on account switch.
 await page.getByRole('button',{name:'切換合成帳號'}).click();
 await page.getByRole('button',{name:'開關合成提案'}).click();
 await expect(page.getByRole('heading',{name:'確認 AI 共享項目提案'})).toBeVisible();
 await expect(page.getByText('未填 → 合成新介紹',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'取消提案',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('已取消');
 assert.equal(await page.evaluate(()=>window.mutations),2);
 await page.getByRole('button',{name:'開關合成提案'}).click();
 await page.getByRole('button',{name:'開關合成提案'}).click();
 await page.getByRole('button',{name:'確認更新既有項目'}).click();
 await expect(page.getByRole('status')).toContainText('已執行');
 assert.equal(await page.evaluate(()=>window.mutations),3);
 await page.getByRole('button',{name:'開關合成提案'}).click();
 await page.getByRole('button',{name:'開關合成提案'}).click();
 await expect(page.getByRole('button',{name:'確認更新既有項目'})).toBeVisible();
 await page.getByRole('button',{name:'切換合成帳號'}).click();
 await expect(page.getByRole('button',{name:'確認更新既有項目'})).toHaveCount(0);
 assert.equal(await page.evaluate(()=>window.mutations),3);
 // One preview and one confirm for legacy sources. Cancel must publish nothing.
 await page.getByRole('button',{name:'開關合成提案'}).click();
 await expect(page.getByRole('heading',{name:'一起安排這趟旅程'})).toBeVisible();
 await page.getByRole('button',{name:'整理既有航班與住宿',exact:true}).click();
 await expect(page.getByRole('dialog').getByText('合成既有住宿',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'取消',exact:true}).click();assert.equal(await page.evaluate(()=>window.mutations),3);
 await page.getByRole('button',{name:'整理既有航班與住宿',exact:true}).click();
 await page.getByRole('button',{name:'確認整理全部摘要',exact:true}).click();
 await expect(page.getByRole('heading',{name:'合成既有住宿',exact:true})).toBeVisible();assert.equal(await page.evaluate(()=>window.mutations),4);
 await page.getByRole('button',{name:'整理既有航班與住宿',exact:true}).click();
 await expect(page.getByRole('button',{name:'確認整理全部摘要',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'取消',exact:true}).click();
 await page.screenshot({path:join(root,'docs/launch/shots/shared-bookings/tidied-mobile-390.png'),fullPage:true});
 await page.setViewportSize({width:1280,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:join(root,'docs/launch/shots/shared-bookings/desktop-1280.png'),fullPage:true});
 assert.deepEqual(errors,[]);
 console.log('PASS TRAVEL_MATES_BROWSER themes=3 mobile=390 desktop=1280 claim_cancel_confirm ambiguity_diff_paste account_switch creation_preview_cancel tidy_preview_cancel_confirm_idempotent no_external_requests');
}finally{await browser?.close();await new Promise(r=>server?server.close(r):r());await rm(work,{recursive:true,force:true});}
