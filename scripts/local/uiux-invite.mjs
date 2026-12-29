/** Real local invitation acceptance; tokens remain only in memory. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium,expect as baseExpect} from '@playwright/test';
import {guard,status,instance,sql} from './common.mjs';
import {literal as q} from './verify-support.mjs';
import {readCredentials} from './seed-data.mjs';
import {accounts,seedUiux,tripB} from './uiux-seed.mjs';
guard();const s=status('u'),credentials=readCredentials('u',instance('u').directory),origin='http://localhost:3300';
const out=process.argv[2]??'/tmp/uiux-invite',expect=baseExpect.configure({timeout:45000});mkdirSync(out,{recursive:true});
assert.equal(s.API_URL,instance('u').api);
const browser=await chromium.launch({headless:true}),errors=[],results=[],identities=[];let context;
async function open(width,index){
 context=await browser.newContext({viewport:{width,height:width===390?844:900},reducedMotion:'reduce'});
 await context.route('**/*',route=>{const u=new URL(route.request().url());return [origin,s.API_URL].includes(u.origin)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();});
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/login');
 await page.getByLabel('合成帳號信箱').fill(credentials.accounts[index]);await page.getByLabel('本次本機密碼').fill(credentials.password);await page.getByRole('button',{name:'本機登入',exact:true}).click();await expect(page.getByRole('link',{name:'進入首頁',exact:true})).toBeVisible();return page;
}
try{
 for(const width of [390,1440]){
  await seedUiux(s);let page=await open(width,0);await page.goto(origin+`/trip/${tripB}/mates`);await page.getByText('邀請新旅伴',{exact:true}).click();await page.getByRole('button',{name:'建立單次邀請連結',exact:true}).click();const link=await page.getByTestId('one-time-link').innerText();assert.ok(link.startsWith(origin+'/invite/m_'));await context.close();
  page=await open(width,3);await page.goto(link);await expect(page.getByRole('heading',{name:'加入這趟旅程',exact:true})).toBeVisible();await page.getByRole('button',{name:'加入旅程',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'請使用已驗證的 Google 帳號登入。'})).toBeVisible();
  // Local Auth fixture only, like the real PG17 tests. Never relax the Google gate.
  const actor=(await accounts(s))[3],identity=crypto.randomUUID();identities.push({id:identity,user:actor.user});
  sql(s.DB_URL,`insert into auth.identities(id,provider_id,user_id,provider,identity_data) values(${q(identity)},${q('uiux-synthetic-'+identity)},${q(actor.user)},'google',${q(JSON.stringify({sub:'uiux-synthetic-'+identity,email:actor.email,email_verified:true}))}::jsonb);`);
  await page.getByRole('button',{name:'加入旅程',exact:true}).click();await expect(page).toHaveURL(origin+`/trip/${tripB}`);await expect(page.getByRole('heading',{name:'合成釜山行（旅途中 Day 2）',exact:true})).toBeVisible();await expect(page.locator('.detail-mates-entry')).toContainText('4 位旅伴');await context.close();
  sql(s.DB_URL,`delete from auth.identities where id=${q(identity)} and user_id=${q(actor.user)} and provider_id=${q('uiux-synthetic-'+identity)};`);
  results.push({width,accepted:true,correctTrip:true,syntheticGoogleIdentity:true,passwordOnlyRejected:true});console.log('PASS invite width='+width);
 }
 assert.deepEqual(errors,[]);writeFileSync(out+'/results.json',JSON.stringify({complete:true,results,errors},null,2));
}catch(e){console.error(String(e.message).replace(/\/invite\/m_[a-f0-9]+/g,'/invite/[redacted]'));process.exitCode=1;}
finally{await context?.close();await browser.close();for(const identity of identities)sql(s.DB_URL,`delete from auth.identities where id=${q(identity.id)} and user_id=${q(identity.user)} and provider_id=${q('uiux-synthetic-'+identity.id)};`);await seedUiux(s);}
