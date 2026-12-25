import { test, expect, type Page } from '@playwright/test';
import { shot, localStatus, preventExternalTraffic } from './support';
import { sql } from '../../scripts/local/common.mjs';
import { readCredentials, emailFor } from '../../scripts/local/seed-data.mjs';
import { demoTrip } from '../../scripts/local/local-demo.mjs';

// Read-only tour of the owner's trial trip through the real login form. Changes no trip data.
async function login(page:Page,actor:string) {
  const { password }=readCredentials('c') as {password:string};
  await page.goto('/login');await page.getByLabel('合成帳號信箱').fill(emailFor(actor));await page.getByLabel('本次本機密碼').fill(password);
  await page.getByRole('button',{name:'本機登入',exact:true}).click();
  await page.getByRole('link',{name:'進入首頁',exact:true}).click();
  await expect(page.locator(`[data-trip-card="${demoTrip}"]`)).toHaveCount(actor==='outsider'?0:1,{timeout:20_000});
}
const pages:[string,string][]=[['','day'],['/plan','plan'],['/wallet','wallet'],['/expense','expense'],['/memo','memo'],['/photos','photos'],['/import','import'],['/settings','settings']];
for(const [device,viewport] of [['desktop',{width:1366,height:900}],['mobile',{width:390,height:844}]] as const)
test(`trial trip tour ${device}`,async({page})=>{
  const count=()=>sql(localStatus().DB_URL,`select version||':'||(select count(*) from trip_itinerary where trip_id=t.id)||':'||(select count(*) from trip_expenses where trip_id=t.id) from trips t where id='${demoTrip}';`,{readonly:true}).trim();
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400&&!r.url().includes('_next'))errors.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);});
  await page.setViewportSize(viewport);await preventExternalTraffic(page);await login(page,'alpha');await shot(page,`tour-${device}-home`);
  const before=count();
  for(const [path,name] of pages){await page.goto(`/trip/${demoTrip}${path}`);await page.waitForLoadState('networkidle');await page.waitForTimeout(700);await shot(page,`tour-${device}-${name}`);}
  if(device==='mobile') await expect(page.locator('nav.btm-tabs')).toBeVisible();
  // Only the date-driven planning -> ongoing step may move the version on first open.
  expect(count().split(':').slice(1)).toEqual(before.split(':').slice(1));
  expect([...new Set(errors)]).toEqual([]);
});
test('uninvited account cannot see the trial trip',async({page})=>{
  await preventExternalTraffic(page);await login(page,'outsider');await page.goto(`/trip/${demoTrip}`);
  // This account has no membership at all, so it stops before any trip content.
  await expect(page.getByText('尚未獲得授權',{exact:true})).toBeVisible();await expect(page.getByText('合成韓國行・試用')).toHaveCount(0);await shot(page,'tour-outsider-denied');
});
