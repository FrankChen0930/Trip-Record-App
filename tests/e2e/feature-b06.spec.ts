import { selectPlanDestination } from '../helpers/plan-controls';
import {test,expect,id} from './mock';
import {destinationsFlow} from '../helpers/destinations-flow';
test.use({phase1:true,member:21});
test('B06 destinations, currency defaults, shared Day 0 and undated time persist',async({page,mock})=>{
 const trip=mock.tables.trips.find(t=>t.id===id(41))!;
 Object.assign(trip,{legacy_eligible:false,lifecycle:'planning',start_date:'2027-01-16',end_date:'2027-01-20',base_currency:'TWD',active_plan_id:null});
 mock.tables.trip_participants.push({trip_id:trip.id,member_id:id(21),kind:'group_member'});
 for(const tab of ['trip_itinerary','trip_bucket_list','trip_expenses'])mock.tables[tab]=mock.tables[tab].filter(r=>r.trip_id!==trip.id);
 await destinationsFlow(page,String(trip.id),async()=>{await mock.changeSession(null);await page.goto('/login');await mock.switchActor(21);await page.reload();});
 expect(mock.tables.trip_destination_settings[0]).toMatchObject({day_zero:true});
 expect(mock.tables.trip_bucket_list.find(c=>c.title==='B06 未定散步')).toMatchObject({price_currency:'JPY'});
 expect(mock.tables.trip_itinerary.find(i=>i.location==='B06 未定散步')).toMatchObject({start_time:null});
 // Search defaults use the selected segment's language and centre, without external traffic.
 await page.goto(`/trip/${trip.id}/plan`);await selectPlanDestination(page,'1');
 const mapTab=page.getByRole('tab',{name:'地圖',exact:true});if(await mapTab.isVisible())await mapTab.click();
 await page.getByPlaceholder('搜尋地點加入備選池…').fill('咖啡');
 await page.getByRole('button',{name:'搜尋',exact:true}).click();
 await expect.poll(()=>mock.writes.find(w=>w.table==='places'&&w.query.endsWith('/search'))?.body).toMatchObject({language:'ja',query:'咖啡'});
 const search=mock.writes.find(w=>w.table==='places'&&w.query.endsWith('/search'))!.body as {lat:number;lng:number};
 expect(search.lat).toBeCloseTo(35.6762,2);expect(search.lng).toBeCloseTo(139.6503,2);
});
