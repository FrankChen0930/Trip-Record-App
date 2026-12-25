import {test,expect} from '@playwright/test';
import {makeFixture,signIn,logout,preventExternalTraffic,localStatus,shot} from './support';
import {sql} from '../../scripts/local/common.mjs';
import {literal} from '../../scripts/local/verify-support.mjs';
import {transportFlow,inspectTransport} from '../helpers/transport-flow';
// LOCAL_SUITE=feature-b12, layer C. Real local services; coordinator owns stack.
test('B12 real stack: ordered transport, simple choice, reload and fresh login persistence',async({page})=>{
 const f=await makeFixture();
 try{
 await preventExternalTraffic(page);await signIn(page,f.owner);
 await transportFlow(page,f.trip,async()=>{await logout(page);await signIn(page,f.owner);});
 const rows=JSON.parse(sql(localStatus().DB_URL,`select json_agg(t order by created_at) from transport_segments t where trip_id=${literal(f.trip)};`,{readonly:true}));
 expect(rows).toHaveLength(2);expect(rows[0]).toMatchObject({mode:'metro',detailed:false,legs:[]});
 expect(rows[1].legs.map((l:{mode:string})=>l.mode)).toEqual(['walk','train','transfer','train','wait']);
 await logout(page);await signIn(page,f.member);await page.goto(`/trip/${f.trip}/wallet`);await inspectTransport(page);await shot(page,'B12-transport');
 }finally{sql(localStatus().DB_URL,`delete from transport_segments where trip_id=${literal(f.trip)};`);await f.cleanup();}
});
