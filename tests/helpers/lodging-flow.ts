import {expect,type Page} from '@playwright/test';
export async function inspectLodging(page:Page){
 const hints=page.getByRole('region',{name:'住宿提醒',exact:true});
 await expect(hints).not.toContainText('缺住宿');await expect(hints).not.toContainText('住宿重疊');
 await expect(hints).toContainText('2027-01-18');await expect(hints).toContainText('B11 第一飯店 → B11 第二飯店');
 await expect(page.getByRole('heading',{name:'🏨 B11 第一飯店',exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'🏨 B11 第二飯店',exact:true})).toBeVisible();
 const split=page.getByLabel('住宿分攤 B11 第二飯店',{exact:true});
 await expect(split.locator('summary')).toContainText('按房分攤 · KRW 301');
 if(!await split.evaluate(el=>(el as HTMLDetailsElement).open))await split.locator('summary').click();
 await expect(split).toContainText('雙床房 標準 · 101 KRW');await expect(split).toContainText('單人房 標準 · 200 KRW');
 const first=page.getByLabel('住宿分攤 B11 第一飯店',{exact:true});
 await expect(first.locator('summary')).toContainText('全體住宿成員平分 · KRW 101');
}
export async function lodgingFlow(page:Page,trip:string,memberIds:string[],relogin:()=>Promise<void>){
 await page.goto(`/trip/${trip}/wallet`);
 const hints=page.getByRole('region',{name:'住宿提醒',exact:true});
 await expect(hints).toContainText('缺住宿');
 for(let i=0;i<2;i++){
  await page.getByRole('button',{name:'新增住宿',exact:true}).click();
  const modal=page.locator('.modal-overlay');
  await modal.getByLabel('住宿名稱',{exact:true}).fill(i?'B11 第二飯店':'B11 第一飯店');
  await modal.getByLabel('入住當地時間',{exact:true}).fill(i?'2027-01-18T15:00':'2027-01-16T15:00');
  await modal.getByLabel('退房當地時間',{exact:true}).fill(i?'2027-01-20T11:00':'2027-01-18T11:00');
  await modal.getByLabel('當地時區',{exact:true}).fill('Asia/Seoul');
  const costs=modal.locator('details');await costs.locator('summary').click();
  await costs.getByLabel('原幣金額',{exact:true}).fill(i?'301':'101');
  await costs.getByLabel('幣別',{exact:true}).selectOption('KRW');
  const guests=modal.getByRole('group',{name:'適用成員（可新增、移除或更換）',exact:true});
  for(const member of memberIds)await guests.locator(`input[value="${member}"]`).check();
  if(i){
   await modal.getByRole('button',{name:'新增分房',exact:true}).click();
   const room=modal.getByRole('group',{name:'房間 1',exact:true});
   await room.getByLabel('房間名稱',{exact:true}).fill('雙床房');await room.getByLabel('房型',{exact:true}).fill('標準');
   await room.getByLabel('各房原幣價格',{exact:true}).fill('101');await room.getByRole('checkbox').nth(0).check();
   await modal.getByRole('button',{name:'儲存住宿',exact:true}).click();
   await expect(modal.getByRole('alert')).toContainText('每位住宿成員須分配至一間房');
   await modal.getByRole('button',{name:'新增分房',exact:true}).click();
   const next=modal.getByRole('group',{name:'房間 2',exact:true});
   await next.getByLabel('房間名稱',{exact:true}).fill('單人房');await next.getByLabel('房型',{exact:true}).fill('標準');
   await next.getByLabel('各房原幣價格',{exact:true}).fill('199');await next.getByRole('checkbox').nth(1).check();
   await modal.getByRole('button',{name:'儲存住宿',exact:true}).click();
   await expect(modal.getByRole('alert')).toContainText('各房價格合計須等於住宿總價');
   await next.getByLabel('各房原幣價格',{exact:true}).fill('200');
  }
  await modal.getByRole('button',{name:'儲存住宿',exact:true}).click();await expect(modal).toHaveCount(0);
 }
 await inspectLodging(page);
 // The backend SELECT has no ordering guarantee. Wait for and edit the named booking,
 // rather than assuming the last card is still the second hotel after a refetch.
 const secondStay=page.locator('.travel-stay').filter({has:page.getByRole('heading',{name:'🏨 B11 第二飯店',exact:true})});
 const editSecondStay=async()=>{
  await expect(secondStay).toHaveCount(1);
  await secondStay.getByRole('button',{name:'編輯住宿',exact:true}).click();
  const modal=page.getByRole('dialog',{name:'編輯住宿',exact:true});
  await expect(modal.getByLabel('住宿名稱',{exact:true})).toHaveValue('B11 第二飯店');
  await expect(modal.getByRole('group',{name:/^房間 \d+$/})).toHaveCount(2);
 };
 // Gaps and overlaps remain saveable, without changing the booking count.
 const editSecond=async(start:string)=>{
  await editSecondStay();
  await page.getByLabel('入住當地時間',{exact:true}).fill(start);
  await page.getByRole('button',{name:'儲存住宿',exact:true}).click();await expect(page.locator('.modal-overlay')).toHaveCount(0);
 };
 await editSecond('2027-01-19T15:00');await expect(hints).toContainText('缺住宿');
 await editSecond('2027-01-17T15:00');await expect(hints).toContainText('住宿重疊');
 await editSecond('2027-01-18T15:00');await inspectLodging(page);
 await page.reload();await inspectLodging(page);
 await relogin();await page.goto(`/trip/${trip}/wallet`);await inspectLodging(page);
 await editSecondStay();
 await expect(page.getByRole('group',{name:'房間 2',exact:true}).getByLabel('各房原幣價格',{exact:true})).toHaveValue('200');
 await page.getByRole('button',{name:'取消',exact:true}).click();
}
