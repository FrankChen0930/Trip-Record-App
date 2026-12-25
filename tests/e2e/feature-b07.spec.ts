import {test,expect,id} from './mock';
import {preferencesFlow,inspectSharedPreferences,openPreferences} from '../helpers/preferences-flow';
test.use({phase1:true,member:21});
test('B07 private defaults, trip override, field sharing and revoke persist across identities',async({page,mock})=>{
 const trip=mock.tables.trips.find(t=>t.id===id(41))!;
 Object.assign(trip,{legacy_eligible:false,lifecycle:'planning',manual_lifecycle:null});
 mock.tables.trip_participants.push({trip_id:trip.id,member_id:id(21),kind:'group_member'},{trip_id:trip.id,member_id:id(22),kind:'one_off'});
 await preferencesFlow(page,String(trip.id),async()=>{await mock.changeSession(null);await page.goto('/login');await mock.switchActor(21);await page.reload();});
 expect(mock.tables.preference_defaults[0].values).toMatchObject({pace:'慢遊'});
 await mock.switchActor(22);await page.reload();await inspectSharedPreferences(page,String(trip.id));
 await mock.switchActor(21);await page.reload();await openPreferences(page);
 await page.getByRole('button',{name:'撤銷所有偏好分享',exact:true}).click();
 await expect(page.getByRole('region',{name:'同行者分享的偏好'})).toContainText('尚無分享偏好');
 await mock.switchActor(22);await page.reload();await openPreferences(page);
 await expect(page.getByRole('region',{name:'同行者分享的偏好'})).toContainText('尚無分享偏好');
});
