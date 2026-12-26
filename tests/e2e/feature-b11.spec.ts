import {test,expect,id} from './mock';
import {lodgingFlow} from '../helpers/lodging-flow';
test.use({phase1:true,member:21});
test('B11 lodging gaps, overlaps, changes and exact room split persist across reload and re-login',async({page,mock})=>{
 const trip=mock.tables.trips.find(t=>t.id===id(41))!;
 Object.assign(trip,{legacy_eligible:false,lifecycle:'planning',manual_lifecycle:null,start_date:'2027-01-16',end_date:'2027-01-20'});
 mock.tables.trip_participants=mock.tables.trip_participants.filter(p=>p.trip_id!==trip.id);
 mock.tables.trip_participants.push(...[21,22].map(n=>({trip_id:trip.id,member_id:id(n),kind:'group_member'})));
 mock.tables.lodging_stays=mock.tables.lodging_stays.filter(s=>s.trip_id!==trip.id);
 await lodgingFlow(page,String(trip.id),[id(21),id(22)],async()=>{
 // A real SELECT without ORDER BY may return a different card order after reload.
 mock.tables.lodging_stays.reverse();await mock.changeSession(null);await page.goto('/login');await mock.switchActor(21);await page.reload();});
 const stays=mock.tables.lodging_stays.filter(s=>s.trip_id===trip.id).sort((a,b)=>String(a.check_in_local).localeCompare(String(b.check_in_local)));expect(stays).toHaveLength(2);
 expect(stays[0].rooms).toEqual([]);expect((stays[1].rooms as {price_minor:number}[]).reduce((n,r)=>n+r.price_minor,0)).toBe(301);
});
