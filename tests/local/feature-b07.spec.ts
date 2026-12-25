import {test,expect} from '@playwright/test';
import {makeFixture,signIn,logout,preventExternalTraffic,shot} from './support';
import {preferencesFlow,inspectSharedPreferences,openPreferences} from '../helpers/preferences-flow';
// LOCAL_SUITE=feature-b07, layer C. Coordinator owns real stack; no response mocks.
test('B07 real stack: private defaults, trip overrides, sharing, reload and re-login persistence',async({page})=>{
 const f=await makeFixture();
 try{
 await preventExternalTraffic(page);await signIn(page,f.owner);
 await preferencesFlow(page,f.trip,async()=>{await logout(page);await signIn(page,f.owner);});
 await logout(page);await signIn(page,f.member);await inspectSharedPreferences(page,f.trip);
 await logout(page);await signIn(page,f.owner);await page.goto(`/trip/${f.trip}/plan`);await openPreferences(page);
 await shot(page,'B07-preferences');await page.getByRole('button',{name:'撤銷所有偏好分享',exact:true}).click();
 await expect(page.getByRole('region',{name:'同行者分享的偏好'})).toContainText('尚無分享偏好');
 await logout(page);await signIn(page,f.member);await page.goto(`/trip/${f.trip}/plan`);await page.reload();await openPreferences(page);
 await expect(page.getByRole('region',{name:'同行者分享的偏好'})).toContainText('尚無分享偏好');
 }finally{await f.cleanup();}
});
