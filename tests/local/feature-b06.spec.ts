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
