import {test,expect} from '@playwright/test';
import {makeFixture,signIn,logout,preventExternalTraffic,localStatus,shot} from './support';
import {sql} from '../../scripts/local/common.mjs';
import {literal} from '../../scripts/local/verify-support.mjs';
import {destinationsFlow} from '../helpers/destinations-flow';
// LOCAL_SUITE=feature-b06, layer C; no response mocks. Coordinator owns the stack.
test('B06 real stack: destinations and Day 0 survive reload and fresh GoTrue login',async({page})=>{
 const f=await makeFixture();const s=localStatus(),t=literal(f.trip);
 sql(s.DB_URL,`update trips set start_date='2027-01-16',end_date='2027-01-20',base_currency='TWD' where id=${t};`);
 await preventExternalTraffic(page);await signIn(page,f.owner);
 await destinationsFlow(page,f.trip,async()=>{await logout(page);await signIn(page,f.owner);});
 await shot(page,'B06-multi-city');const stored=JSON.parse(sql(s.DB_URL,`select json_build_object('day_zero',(select day_zero from app_destinations.settings where trip_id=${t}),'segments',(select json_agg(d order by position) from app_destinations.segments d where trip_id=${t}),'undated',(select count(*) from trip_itinerary where trip_id=${t} and start_time is null),'currency',(select price_currency from trip_bucket_list where trip_id=${t} and title='B06 未定散步'));`,{readonly:true}));
 expect(stored.day_zero).toBe(true);expect(stored.segments.map((d:{city:string})=>d.city)).toEqual(['首爾','東京']);expect(stored.undated).toBe(1);expect(stored.currency).toBe('JPY');
 // Independent participant login reads the same shared calendar setting.
 await logout(page);await signIn(page,f.member);await page.goto(`/trip/${f.trip}/plan`);
 await page.getByRole('button',{name:'設定',exact:true}).click();
 await expect(page.getByLabel('從 Day 0 開始計算',{exact:true})).toBeChecked();
});

// Separate synthetic fixture only. Coordinator runs with LOCAL_SUITE=feature-b06.
test('Phase 4A real stack: Taipei midnight selects today, shared formal plan agrees and manual day survives refetch', async ({ page }) => {
 const f = await makeFixture(), s = localStatus(), t = literal(f.trip);
 sql(s.DB_URL, `update trips set name='合成日期核對', start_date='2026-12-26', end_date='2026-12-30', start_timezone='Asia/Taipei', end_timezone='Asia/Taipei', manual_lifecycle='ongoing' where id=${t};
 insert into trip_itinerary(trip_id,day,start_time,end_time,location,transport_type,item_type) values
 (${t},1,'09:00','10:00','合成第一天散步','步行','activity'),
 (${t},2,'12:00','13:00','合成廣藏市場','步行','activity');`);
 await preventExternalTraffic(page);
 await signIn(page, f.owner);
 await page.clock.install({ time: new Date('2026-12-26T15:30:00Z') });
 const chip = (day: number) => page.getByRole('group', { name: '選擇行程日期' }).getByRole('button', { name: new RegExp(`^Day ${day} `) });
 await page.goto(`/trip/${f.trip}`);
 await expect(chip(1)).toHaveAttribute('aria-pressed', 'true');
 await page.clock.setFixedTime(new Date('2026-12-26T16:00:00Z'));
 await page.reload();
 await expect(chip(2)).toHaveAttribute('aria-pressed', 'true');
 await expect(page.getByRole('article', { name: /合成廣藏市場/ })).toBeVisible();
 await expect(page.getByTestId('travel-today')).toContainText('12:00 合成廣藏市場');
 await chip(1).click();
 sql(s.DB_URL, `update trip_itinerary set location='合成重抓後第一天' where trip_id=${t} and day=1;`);
 const response = page.waitForResponse(r => r.url().endsWith('/rpc/app_formal_itinerary') && r.ok());
 await page.clock.runFor(21_000);
 await response;
 await expect(page.getByRole('article', { name: /合成重抓後第一天/ })).toBeVisible();
 await expect(chip(1)).toHaveAttribute('aria-pressed', 'true');
 await expect(page.getByTestId('travel-today')).toContainText('12:00 合成廣藏市場');
 await page.goto('/');
 const today = page.getByTestId('travel-today').filter({ hasText: '合成日期核對' });
 await expect(today).toContainText('下一站 12:00 合成廣藏市場');
 await today.getByRole('link', { name: '看今天', exact: true }).click();
 await expect(chip(2)).toHaveAttribute('aria-pressed', 'true');
 await shot(page, 'phase4a-today');
});
