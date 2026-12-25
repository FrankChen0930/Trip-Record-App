import {test,expect} from '@playwright/test';
import {makeFixture,signIn,logout,preventExternalTraffic,localStatus,shot} from './support';
import {sql} from '../../scripts/local/common.mjs';
import {literal} from '../../scripts/local/verify-support.mjs';
import {recycleFlow,recyclePersonalRows} from '../helpers/recycle-flow';
// LOCAL_SUITE=feature-c08, layer C. No routes mocked; coordinator owns the stack.
test('C08 real stack: recycle + snapshot restore survive reload and fresh GoTrue login',async({page})=>{
 const f=await makeFixture();await preventExternalTraffic(page);await signIn(page,f.owner);
 await recycleFlow(page,f.trip,async()=>{await logout(page);await signIn(page,f.owner);});
 const s=localStatus(),t=literal(f.trip);
 sql(s.DB_URL,`insert into trip_memos(trip_id,title,content,type,member_id) values(${t},'C08 共用筆記','C08 共用筆記內容','text',null);
 insert into trip_expenses(trip_id,item_name,amount,created_by,payer,participants) values(${t},'C08 未付款支出',100,${literal(f.owner.member)},${literal(f.owner.member)},array[${literal(f.owner.member)}]);
 insert into wallet_items(trip_id,title,category,created_by) values(${t},'C08 未付款票券','ticket',${literal(f.owner.member)});`);
 await recyclePersonalRows(page,f.trip,async()=>{await logout(page);await signIn(page,f.owner);});
 const count=(text:string)=>Number(sql(s.DB_URL,text,{readonly:true}).trim());
 expect(count(`select count(*) from trip_bucket_list where trip_id=${t} and deleted_at is null;`)).toBe(1);
 expect(count(`select count(*) from trip_plan_snapshots where trip_id=${t} and restored_from is not null;`)).toBe(1);
 expect(count(`select count(*) from trip_itinerary i join trips t on t.id=i.trip_id where i.trip_id=${t} and i.plan_id=t.active_plan_id and i.deleted_at is null;`)).toBe(1);
 // A current participant may use the bin, but cannot restore a formal snapshot.
 await logout(page);await signIn(page,f.member);await page.goto(`/trip/${f.trip}/recycle`);
 await expect(page.getByRole('button',{name:/^復原版本 /}).first()).toBeDisabled();await shot(page,'C08-recycle-bin');
 // Keep synthetic fixture for coordinator inspection, as with the import suite.
});
