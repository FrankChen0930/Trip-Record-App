import {test,expect} from '@playwright/test';
import {makeFixture,signIn,logout,preventExternalTraffic,localStatus,shot} from './support';
import {sql} from '../../scripts/local/common.mjs';
import {literal} from '../../scripts/local/verify-support.mjs';
import {lodgingFlow,inspectLodging} from '../helpers/lodging-flow';
// LOCAL_SUITE=feature-b11, LOCAL_LAYER=c. Coordinator owns the real stack.
test('B11 real stack: lodging reminders, room allocation, reload and fresh GoTrue login',async({page})=>{
 const f=await makeFixture();const s=localStatus(),t=literal(f.trip);
 try{
  sql(s.DB_URL,`update trips set start_date='2027-01-16',end_date='2027-01-20' where id=${t};`);
  await preventExternalTraffic(page);await signIn(page,f.owner);
  await lodgingFlow(page,f.trip,[f.owner.member,f.member.member],async()=>{await logout(page);await signIn(page,f.owner);});
  await shot(page,'B11-lodging-rooms');const rows=JSON.parse(sql(s.DB_URL,`select json_agg(s order by created_at) from lodging_stays s where trip_id=${t};`,{readonly:true}));
  expect(rows).toHaveLength(2);expect(rows[0].rooms).toEqual([]);
  expect(rows[1].rooms.map((r:{price_minor:number})=>r.price_minor)).toEqual([101,200]);
  expect(rows[1].rooms.flatMap((r:{member_ids:string[]})=>r.member_ids).sort()).toEqual([f.owner.member,f.member.member].sort());
  await logout(page);await signIn(page,f.member);await page.goto(`/trip/${f.trip}/wallet`);await inspectLodging(page);
 }finally{
  sql(s.DB_URL,`delete from travel_timeline_refs where trip_id=${t} and ref_type='lodging_stay';delete from lodging_stays where trip_id=${t};`);
  await f.cleanup();
 }
});
