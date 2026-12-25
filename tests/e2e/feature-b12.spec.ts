import {test,expect,id} from './mock';
import {transportFlow} from '../helpers/transport-flow';
test.use({phase1:true,member:21});
test('B12 simple selection and ordered route survive reload and re-login without motorcycle fallback',async({page,mock})=>{
 const trip=mock.tables.trips.find(t=>t.id===id(41))!;
 Object.assign(trip,{legacy_eligible:false,lifecycle:'planning',manual_lifecycle:null,default_transport:null});
 mock.tables.trip_participants.push({trip_id:trip.id,member_id:id(21),kind:'group_member'});
 await transportFlow(page,String(trip.id),async()=>{await mock.changeSession(null);await page.goto('/login');await mock.switchActor(21);await page.reload();});
 expect(mock.tables.transport_segments).toHaveLength(2);
 expect(mock.tables.transport_segments[0]).toMatchObject({mode:'metro',detailed:false,legs:[]});
 expect((mock.tables.transport_segments[1].legs as {mode:string}[]).map(l=>l.mode)).toEqual(['walk','train','transfer','train','wait']);
});
