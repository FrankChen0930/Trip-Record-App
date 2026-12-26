import { expenseEntry } from '../helpers/expense-entry';
import {test,expect,id,png} from './mock';
test.use({phase1:true,member:21,clockTime:'2027-01-16T00:00:00Z'});
test('K02→K03 daily retry, skip, ad-hoc, completion photos, archive and reasoned reopen (desktop + mobile)',async({page,mock})=>{
 test.setTimeout(120_000);
 // Coordinate regression renders the map; exact tile requests receive a synthetic PNG, never a network connection.
 await page.route(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/,route=>route.fulfill({contentType:'image/png',body:png}));
 await page.addInitScript(()=>{Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition:(_ok:unknown,denied:(e:{code:number})=>void)=>denied({code:1})},configurable:true});});
 const trip=mock.tables.trips.find(t=>t.id===id(41))!;trip.start_date='2027-01-16';trip.end_date='2027-01-20';trip.lifecycle='ongoing';for(const member of [21,22,23])mock.tables.trip_participants.push({trip_id:trip.id,member_id:id(member),kind:'group_member'});
 mock.tables.trip_itinerary=mock.tables.trip_itinerary.filter(i=>i.trip_id!==trip.id);
 for(let n=1;n<=3;n++)mock.tables.trip_itinerary.push({id:id(900+n),trip_id:trip.id,day:1,item_type:'activity',location:`合成第${n}站`,start_time:'10:00',end_time:'11:00',lat:37,lng:127});
 for(const mobile of [false,true]){
  await page.setViewportSize(mobile?{width:390,height:844}:{width:1280,height:900});
  await page.goto(`/trip/${trip.id}`);const daily=page.getByRole('region',{name:'實際造訪'});await expect(daily).toBeVisible();
  if(!mobile){
   await daily.getByLabel('我不去 · 合成第3站').check();
   await daily.getByRole('button',{name:'確認本日造訪'}).click();await expect(daily).toContainText('已新增 2 筆造訪');
   await daily.getByRole('button',{name:'確認本日造訪'}).click();await expect(daily).toContainText('已新增 0 筆造訪');expect(mock.tables.actual_visits).toHaveLength(2);
   await daily.getByRole('button',{name:'更正 合成第1站',exact:true}).click();
   await daily.getByLabel('實際造訪日期').fill('2027-01-17');await daily.getByRole('group',{name:'私人評價',exact:true}).getByRole('radio',{name:'5 分',exact:true}).check();
   await daily.getByRole('button',{name:'手動補登臨時站'}).click();
   await expect.poll(()=>mock.tables.actual_visits.find(v=>v.itinerary_id===id(901))?.visit_date).toBe('2027-01-17');
   expect(mock.tables.actual_visits.find(v=>v.itinerary_id===id(901))).toMatchObject({lat:37,lng:127,private_rating:5});
   await daily.getByRole('button',{name:'確認本日造訪'}).click();await expect(daily).toContainText('已新增 0 筆造訪');expect(mock.tables.actual_visits).toHaveLength(2);
   await daily.getByLabel('臨時站名稱').fill('合成臨時咖啡');await daily.getByRole('button',{name:'手動補登臨時站'}).click();await expect(daily).toContainText('3 處地點 · 3 次造訪');
  }
  expect(mock.tables.actual_visits).toHaveLength(3);expect(mock.tables.actual_visits.some(v=>v.location==='合成第3站')).toBe(false);
  await page.goto(`/trip/${trip.id}/settings`);const settings=page.getByRole('region',{name:'旅程狀態'});
  await settings.getByLabel('狀態變更原因').fill('合成帳目確認完成');await settings.getByRole('button',{name:'完成旅程',exact:true}).click();await expect(settings.getByText('已完成',{exact:true})).toBeVisible();await expect(settings.getByRole('listitem').filter({hasText:'已完成'})).toHaveAttribute('aria-current','step');
  await page.goto(`/trip/${trip.id}/expense`);await expect(expenseEntry(page)).toBeDisabled();
  await page.goto(`/trip/${trip.id}/photos`);await expect(page.getByRole('button',{name:'上傳照片',exact:true})).toBeEnabled();
  const before=mock.tables.trip_photos.length;await page.locator('input[type=file]').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});await expect.poll(()=>mock.tables.trip_photos.length).toBe(before+1);expect(mock.tables.trip_photos.at(-1)).toMatchObject({trip_id:trip.id,is_storage:true,url:''});
  await page.goto(`/trip/${trip.id}/settings`);await settings.getByLabel('狀態變更原因').fill('合成封存原因');await settings.getByRole('button',{name:'封存旅程',exact:true}).click();await expect(settings.getByText('已封存',{exact:true})).toBeVisible();await expect(settings.getByRole('listitem').filter({hasText:'已封存'})).toHaveAttribute('aria-current','step');
  await page.goto(`/trip/${trip.id}`);await expect(daily.getByRole('button',{name:'確認本日造訪'})).toBeDisabled();
  await page.goto(`/trip/${trip.id}/photos`);await expect(page.getByRole('button',{name:'上傳照片',exact:true})).toHaveCount(0);
  await page.goto(`/trip/${trip.id}/settings`);await expect(settings.getByRole('button',{name:'重開至整理中'})).toBeDisabled();await settings.getByLabel('狀態變更原因').fill('合成補登原因');await settings.getByRole('button',{name:'重開至整理中'}).click();await expect(settings.getByText('整理中',{exact:true})).toBeVisible();
 }
 expect(mock.tables.trip_itinerary.filter(i=>i.trip_id===trip.id)).toHaveLength(3);expect(mock.tables.trip_lifecycle_events.filter(e=>e.reason==='合成補登原因')).toHaveLength(2);expect(mock.blocked).toEqual([]);
});

test('R15 membership on and multi-currency off settles legacy names to UUIDs, re-reads zero after reload',async({page,mock})=>{
 const trip=mock.tables.trips.find(t=>t.id===id(41))!;trip.lifecycle='ongoing';trip.manual_lifecycle=null;
 mock.tables.trip_participants.push({trip_id:trip.id,member_id:id(21),kind:'group_member'},{trip_id:trip.id,member_id:id(20),kind:'group_member'});
 const creditor=mock.tables.trip_members.find(m=>m.id===id(20))!;const debtor=mock.tables.trip_members.find(m=>m.id===id(21))!;
 mock.tables.trip_expenses=mock.tables.trip_expenses.filter(e=>e.trip_id!==trip.id);
 mock.tables.trip_expenses.push({id:id(950),trip_id:trip.id,item_name:'合成舊台幣帳',payer:creditor.nickname,participants:[creditor.nickname,debtor.nickname],amount:200,split_type:'equal',is_transfer:false,created_by:creditor.id});
 await page.goto(`/trip/${trip.id}/expense`);
 await expect(page.getByRole('button',{name:'清帳',exact:true})).toBeEnabled();
 await page.getByRole('button',{name:'清帳',exact:true}).click();
 await page.getByRole('button',{name:'確清帳',exact:true}).click();
 await expect(page.getByText('目前帳目已平清',{exact:true})).toBeVisible();
 const calls=mock.writes.filter(w=>w.table==='app_settle_transfer');expect(calls).toHaveLength(1);
 expect(calls[0].body).toMatchObject({p_to:creditor.id,p_amount:'10000',p_currency:'TWD'});
 expect(mock.tables.trip_expenses.filter(e=>e.trip_id===trip.id&&e.is_transfer)).toHaveLength(1);
 await page.reload();await expect(page.getByText('目前帳目已平清',{exact:true})).toBeVisible();expect(mock.blocked).toEqual([]);
});
