import {test,expect} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {makeFixture,signIn,logout,preventExternalTraffic,localStatus,shot} from './support';
import {sql} from '../../scripts/local/common.mjs';
import {literal,rpc} from '../../scripts/local/verify-support.mjs';
// Written for LOCAL_SUITE=feature-a09, layer C; coordinator runs the real stack.
test('A09 real Storage sizes, owner preview, fresh login and non-owner denial',async({page})=>{
 const f=await makeFixture(),s=localStatus();
 const path=`trips/${f.trip}/day1/${f.owner.member}_a09.jpg`,thumb=path.replace('.jpg','_thumb.webp');
 const storage=createClient(s.API_URL,s.SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}}).storage.from('trip-photos-local');
 try{
  expect((await storage.upload(path,new Uint8Array(70),{contentType:'image/jpeg'})).error).toBeNull();
  expect((await storage.upload(thumb,new Uint8Array(15),{contentType:'image/webp'})).error).toBeNull();
  sql(s.DB_URL,`update trip_members set platform_role='owner' where id=${literal(f.owner.member)};insert into app_local.photo_uploads(path,trip_id,member_id,day) values(${literal(path)},${literal(f.trip)},${literal(f.owner.member)},1);insert into trip_photos(trip_id,day,url,is_storage,storage_path) values(${literal(f.trip)},1,'',true,${literal(path)});`);
  const response=await rpc(s,f.owner,'app_storage_usage_rows');expect(response.ok).toBe(true);
  const rows=await response.json(),row=rows.find((r:{storagePath:string})=>r.storagePath===path);
  expect(row.sizeBytes).toBe(70);expect(row.thumbnailBytes).toBe(15);expect(row.uploaderMemberId).toBe(f.owner.member);
  await preventExternalTraffic(page);await signIn(page,f.owner);await page.goto('/manage?section=usage');
  await expect(page.getByText(new RegExp(`旅程 ${f.trip}：1 張／筆，容量 85 位元組`))).toBeVisible();
  await page.getByLabel('參考容量（位元組，僅本頁預覽）').fill('100');
  await page.getByLabel('警告百分比（由小到大，以逗號分隔）').fill('60,80,90');
  await expect(page.getByRole('status')).toContainText('嚴重警告：已達 90%');await shot(page,'A09-storage-warning');
  await expect(page.getByText('容量與門檻僅供本頁預覽，永不因用量阻擋上傳。')).toBeVisible();
  await page.getByLabel('警告百分比（由小到大，以逗號分隔）').fill('90,80,60');await expect(page.getByRole('alert').filter({hasText:/./})).toContainText('三個遞增');
  await page.reload();await expect(page.getByRole('heading',{name:'儲存用量',exact:true}).first()).toBeVisible();
  await logout(page);await signIn(page,f.owner);await page.goto('/manage?section=usage');await expect(page.getByText(new RegExp(`旅程 ${f.trip}：1 張／筆，容量 85 位元組`))).toBeVisible();
  expect((await rpc(s,f.member,'app_storage_usage_rows')).ok).toBe(false);
  await logout(page);await signIn(page,f.member);await page.goto('/manage?section=usage');await expect(page.getByRole('alert').filter({hasText:/./})).toContainText('你沒有管理權限');
 }finally{
  await storage.remove([path,thumb]);sql(s.DB_URL,`update trip_members set platform_role='member' where id=${literal(f.owner.member)};`);await f.cleanup();
 }
});
