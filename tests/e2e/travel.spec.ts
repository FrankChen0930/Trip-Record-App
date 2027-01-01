import { openExpense } from '../helpers/expense-entry';
import { test, expect, id } from './mock';
test.describe('travel flag on',()=>{
 test.use({clockTime:'2027-01-16T00:00:00Z'});
 test('add flight, lodging, own ticket and open from today; version conflict is visible',async({page,mock},info)=>{
  test.setTimeout(90_000);
  for(const row of mock.tables.trip_itinerary) if(row.trip_id===id(41)){row.lat=null;row.lng=null;}
  const trip=mock.tables.trips.find(t=>t.id===id(41))!;trip.start_date='2027-01-16';trip.end_date='2027-01-20';
  mock.tables.trip_itinerary.push({id:id(888),trip_id:id(41),day:1,start_time:'09:30:00',end_time:null,location:'合成河畔散步',transport_type:'步行',item_type:'activity',note:null,map_url:null});
  await page.goto(`/trip/${id(41)}/wallet`);
  await expect(page.getByRole('heading',{name:'旅行票夾',exact:true})).toBeVisible();
  await page.locator('summary').filter({hasText:/^新增$/}).click();
  await page.getByRole('button',{name:'新增航班',exact:true}).click();
  await page.getByLabel('航班編號').fill('DEMO101');await page.getByLabel('出發機場').fill('TPE');await page.getByLabel('抵達機場').fill('ICN');
  await page.getByLabel('出發當地時間').fill('2027-01-16T10:00');await page.getByLabel('抵達當地時間').fill('2027-01-16T13:30');
  await page.getByRole('button',{name:'儲存航班',exact:true}).click();
  await expect(page.getByRole('heading',{name:/DEMO101/})).toBeVisible();
  await expect(page.getByText(/飛行 2 小時 30 分/)).toBeVisible();
  const flightCard=page.locator('.travel-boarding').filter({hasText:'DEMO101'});
  await expect(flightCard.locator('.travel-airports > div').first()).toContainText('10:00');
  await expect(flightCard.locator('.travel-airports > div').first()).toContainText('台北／桃園');
  await expect(flightCard.locator('.travel-airports > div').last()).toContainText('13:30');
  await expect(flightCard.locator('.travel-airports > div').last()).toContainText('首爾／仁川');
  await expect(flightCard.locator('.travel-airports')).toHaveAttribute('title',/2027-01-16T10:00.*Asia\/Taipei.*2027-01-16T13:30.*Asia\/Seoul/);
  await page.getByRole('button',{name:'新增住宿',exact:true}).click();
  await page.getByLabel('住宿名稱').fill('範例河畔旅店');await page.getByLabel('當地地址').fill('合成路 18 號');
  await page.getByLabel('地圖連結').fill('https://example.test/demo-map');
  await page.getByLabel('入住當地時間').fill('2027-01-16T15:00');await page.getByLabel('退房當地時間').fill('2027-01-18T11:00');
  await page.getByRole('button',{name:'儲存住宿',exact:true}).click();
  await expect(page.getByRole('heading',{name:'🏨 範例河畔旅店'})).toBeVisible();
  const stayDates=page.locator('.travel-stay .travel-date-blocks');
  await expect(stayDates).toHaveAttribute('title',/2027-01-16T15:00.*2027-01-18T11:00.*Asia\/Seoul/);
  await expect(stayDates).toContainText('01/16');
  await expect(stayDates).toContainText('01/18');
  await expect(stayDates).toContainText('15:00 當地時間');
  await expect(stayDates).toContainText('11:00 當地時間');
  await page.getByRole('button',{name:'新增交通',exact:true}).click();
  await page.getByLabel('交通方式').selectOption('walk');
  await page.getByRole('button',{name:'儲存交通',exact:true}).click();
  await expect(page.getByText('估計',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'新增票券',exact:true}).click();
  await page.getByLabel('票券名稱').fill('合成展館入場券');await page.getByLabel('票券類別').selectOption('ticket');
  await page.getByLabel('使用當地時間').fill('2027-01-16T14:00');await page.getByLabel('預約狀態').selectOption('reserved');
  await page.getByLabel('連結既有預訂').selectOption({label:'航班 · DEMO101'});
  await page.getByLabel('領取／使用狀態').selectOption('received');
  await page.getByRole('button',{name:'儲存票券',exact:true}).click();
  await expect(page.getByText('01/16（六） 14:00 當地時間',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:/合成展館入場券.*查看詳情/}).click();
  await page.getByRole('button',{name:'編輯自己的私人資料'}).click();
  await page.getByLabel('訂位代碼').fill('DEMO-ONLY-ME');await page.getByLabel('座位',{exact:true}).fill('12A');
  await page.getByLabel('票券網址').fill('https://example.test/demo-ticket');
  await page.getByRole('button',{name:'儲存私人資料'}).click();await expect(page.getByText('DEMO-ONLY-ME',{exact:true})).toHaveCount(0);await page.getByRole('button',{name:'顯示票碼',exact:true}).click();await expect(page.getByText('DEMO-ONLY-ME',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'關閉',exact:true}).click();
  await expect(page.getByText('DEMO-ONLY-ME')).toHaveCount(0);
  // Simulate an editor changing the version between this client's list and save.
  await page.getByRole('button',{name:'編輯票券',exact:true}).click();
  mock.tables.wallet_items[0].version=2;
  await page.getByLabel('票券名稱').fill('不應覆蓋的名稱');await page.getByRole('button',{name:'儲存票券',exact:true}).click();
  await expect(page.locator('form').getByRole('alert')).toContainText('資料已被他人更新，請重新整理');
  await page.getByRole('button',{name:'取消',exact:true}).click();
  await page.locator('summary').filter({hasText:/^篩選/}).click();
  await page.getByLabel('篩選類別').selectOption('flight');await expect(page.getByRole('heading',{name:'合成展館入場券',exact:true})).toHaveCount(0);
  await page.getByLabel('篩選類別').selectOption('ticket');await expect(page.getByRole('heading',{name:'合成展館入場券',exact:true})).toBeVisible();
  if(info.project.name==='desktop-chromium') { await page.setViewportSize({width:390,height:844});await page.screenshot({path:'docs/screenshots/phase2-travel-wallet.png'}); }
  await page.getByRole('link',{name:'← 返回旅程'}).click();
  const today=page.getByTestId('travel-today');await expect(today).toBeVisible();
  await expect(today).toContainText('範例河畔旅店');await expect(today).toContainText('合成河畔散步');await expect(today).toContainText('DEMO101');
  await expect(today).not.toContainText('DEMO-ONLY-ME');
  if(info.project.name==='desktop-chromium') { await today.scrollIntoViewIfNeeded();await page.screenshot({path:'docs/screenshots/phase2-travel-today.png'}); }
  await today.getByRole('button',{name:/合成展館入場券/}).click();await expect(page.getByText('DEMO-ONLY-ME',{exact:true})).toHaveCount(0);await page.getByRole('button',{name:'顯示票碼',exact:true}).click();await expect(page.getByText('DEMO-ONLY-ME',{exact:true})).toBeVisible();
  expect(mock.writes.filter(w=>w.table==='app_save_travel_booking'&&(w.body as {p_kind:string}).p_kind==='flight')).toHaveLength(1);
  expect(mock.tables.wallet_items[0].ref_id).toBe(mock.tables.flight_segments[0].id);
  expect(mock.tables.transport_segments[0].mode).toBe('walk');
  expect(mock.tables.booking_private_details[0].shared_with).toEqual([]);
  expect((mock.writes.filter(w=>w.table==='app_save_travel_booking'&&(w.body as {p_kind:string;p_version:number}).p_kind==='wallet'&&(w.body as {p_version:number}).p_version===1)[0].body as {p_version:number}).p_version).toBe(1);
  expect(mock.blocked).toEqual([]);
 });
 test('another member cannot get a private ticket or its details in API responses',async({page,mock})=>{
  mock.tables.wallet_items.push({id:id(810),trip_id:id(41),title:'其他人的私人票券',category:'ticket',created_by:id(23),version:1,use_local:'2027-01-16T14:00',tz:'Asia/Seoul',reservation_status:'reserved',payment_status:'unpaid',ticket_status:'received'});
  mock.tables.wallet_item_holders.push({wallet_item_id:id(810),member_id:id(23)});
  mock.tables.booking_private_details.push({id:id(820),owner_member_id:id(23),ref_type:'wallet_item',ref_id:id(810),booking_code:'DEMO-OTHER-PRIVATE',shared_with:[],version:1});
  const bodies:unknown[]=[];
  page.on('response',async response=>{if(response.url().includes('/rest/v1/wallet_items')) bodies.push(await response.json());});
  await page.goto(`/trip/${id(41)}/wallet`);await expect(page.getByRole('heading',{name:'旅行票夾',exact:true})).toBeVisible();await expect(page.getByText('載入旅行資料中…',{exact:true})).toHaveCount(0);await expect(page.getByTestId('travel-wallet')).toHaveCount(0);
  await expect(page.getByText('其他人的私人票券')).toHaveCount(0);
  const result=await page.evaluate(async (ref)=>{
   const session=JSON.parse(localStorage.getItem('sb-127-auth-token')!);
   return await fetch(`http://127.0.0.1:54321/rest/v1/booking_private_details?ref_id=eq.${ref}`,{headers:{authorization:`Bearer ${session.access_token}`}}).then(r=>r.json());
  },id(810));
  expect(result).toEqual([]);expect(bodies).toEqual([[]]);expect(mock.blocked).toEqual([]);
 });
});

test.describe('BATCH3 K02 mobile and desktop',()=>{
 test.use({clockTime:'2027-01-16T00:00:00Z'});
 test('flight → two stays → home ticket → deposit accept twice → KRW expense → settlement',async({page,mock})=>{
  test.setTimeout(120_000);
  const trip=mock.tables.trips.find(t=>t.id===id(41))!;trip.start_date='2027-01-16';trip.end_date='2027-01-20';
  for(const row of mock.tables.trip_itinerary)if(row.trip_id===id(41)){row.lat=null;row.lng=null;}
  await page.goto(`/trip/${id(41)}/wallet`);
  await page.locator('summary').filter({hasText:/^新增$/}).click();
  await page.getByRole('button',{name:'新增航班',exact:true}).click();
  await page.getByLabel('航班編號').fill('DEMO303');await page.getByLabel('出發當地時間').fill('2027-01-16T08:00');await page.getByLabel('抵達當地時間').fill('2027-01-16T11:30');
  await page.getByRole('button',{name:'儲存航班',exact:true}).click();await expect(page.getByText(/飛行 2 小時 30 分/)).toBeVisible();
  for(const [name,start,end] of [['合成旅館甲','2027-01-16','2027-01-18'],['合成旅館乙','2027-01-18','2027-01-20']]){
   await page.getByRole('button',{name:'新增住宿',exact:true}).click();await page.getByLabel('住宿名稱').fill(name);
   await page.getByLabel('入住當地時間').fill(`${start}T15:00`);await page.getByLabel('退房當地時間').fill(`${end}T11:00`);
   await page.getByRole('button',{name:'儲存住宿',exact:true}).click();await expect(page.getByRole('heading',{name:`🏨 ${name}`})).toBeVisible();
  }
  expect(mock.tables.lodging_stays).toHaveLength(2);
  await page.goto(`/trip/${id(41)}`);const fixed=page.getByRole('region',{name:'固定航班與住宿'});await expect(fixed.filter({hasText:'DEMO303'})).toBeVisible();await expect(fixed.filter({hasText:'合成旅館甲'})).toBeVisible();await page.goto(`/trip/${id(41)}/wallet`);
  await page.locator('summary').filter({hasText:/^新增$/}).click();
  await page.getByRole('button',{name:'新增票券',exact:true}).click();await page.getByLabel('票券名稱').fill('合成今日票');
  await page.getByLabel('使用當地時間').fill('2027-01-16T14:00');await page.getByLabel('預約狀態').selectOption('reserved');await page.getByRole('button',{name:'儲存票券',exact:true}).click();
  await page.getByRole('button',{name:/合成今日票.*查看詳情/}).click();await page.getByRole('button',{name:'編輯自己的私人資料'}).click();await page.getByLabel('座位',{exact:true}).fill('DEMO-12A');await page.getByRole('button',{name:'儲存私人資料'}).click();await expect(page.getByText('DEMO-12A',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'關閉',exact:true}).click();await page.goto('/');
  const today=page.getByTestId('travel-today');await expect(today).toContainText('合成今日票');await today.getByRole('button',{name:/合成今日票/}).click();await expect(page.getByText('DEMO-12A',{exact:true})).toBeVisible();
  const payments=page.getByRole('region',{name:'訂單付款'});await payments.getByText('新增付款事件',{exact:true}).click();
  await payments.getByLabel('訂單原幣總價').fill('100000');await payments.getByLabel('本次原幣付款').fill('30000');await payments.getByRole('button',{name:'儲存付款',exact:true}).click();
  await expect(payments).toContainText('待付 70,000 · 實支 0');await payments.getByRole('button',{name:'拒絕',exact:true}).click();await expect(payments).toContainText('拒絕入帳');await expect(payments).toContainText('已付 30,000');
  await payments.getByRole('button',{name:'接受',exact:true}).click();await expect(payments).toContainText('待付 70,000 · 實支 30,000');await payments.getByRole('button',{name:'接受',exact:true}).click();
  await expect.poll(()=>mock.writes.filter(w=>w.table==='app_decide_booking_payment'&&(w.body as {p_decision:string}).p_decision==='accept').length).toBe(2);
  expect(mock.tables.trip_expenses.filter(e=>e.payment_event_id)).toHaveLength(1);
  await page.getByRole('button',{name:'關閉',exact:true}).click();await page.goto(`/trip/${id(41)}/wallet`);
  await page.getByRole('button',{name:'編輯票券',exact:true}).click();await page.getByLabel('預約狀態').selectOption('cancelled');await page.getByRole('button',{name:'儲存票券',exact:true}).click();
  await expect(page.getByText('取消此訂單？請核對相關固定行程與付款；既有支出會保留，不會自動刪帳。',{exact:true})).toBeVisible();await page.getByRole('button',{name:'仍要取消',exact:true}).click();for(const label of ['已取消','尚未付款','尚未領票'])await expect(page.getByTestId('travel-wallet').locator('.travel-status-chips').getByText(label,{exact:true})).toBeVisible();expect(mock.tables.trip_expenses.filter(e=>e.payment_event_id)).toHaveLength(1);
  await page.goto(`/trip/${id(41)}/expense`);
  await openExpense(page);const modal=page.locator('.modal-content');await modal.getByPlaceholder('例如：晚餐、油錢').fill('合成韓元點心');await modal.getByRole('combobox',{name:'支出幣別'}).selectOption('KRW');await modal.getByPlaceholder('0',{exact:true}).fill('12000');await modal.getByRole('button',{name:'儲存',exact:true}).click();
  await expect(page.getByRole('heading',{name:'合成韓元點心',exact:true})).toBeVisible();await expect(page.getByRole('region',{name:'多幣別結算'})).toContainText('缺少匯率');
  expect(mock.tables.travel_timeline_refs).toHaveLength(3);expect(mock.blocked).toEqual([]);
 });
 test('second passenger cannot retrieve first passenger seat or booking code',async({page,mock})=>{
  mock.tables.flight_segments.push({id:id(880),trip_id:id(41),flight_no:'DEMO-PRIVATE',created_by:id(22),dep_local:'2027-01-16T08:00',dep_tz:'Asia/Taipei',arr_local:'2027-01-16T11:30',arr_tz:'Asia/Seoul',version:1});
  mock.tables.flight_segment_passengers.push({segment_id:id(880),member_id:id(22)},{segment_id:id(880),member_id:id(23)});
  mock.tables.booking_private_details.push({id:id(881),owner_member_id:id(22),ref_type:'flight_segment',ref_id:id(880),seat:'DEMO-FIRST-SEAT',booking_code:'DEMO-FIRST-CODE',shared_with:[],version:1});
  await page.goto('/');await mock.switchActor(23);await page.goto(`/trip/${id(41)}/wallet`);await expect(page.getByRole('heading',{name:/DEMO-PRIVATE/})).toBeVisible();
  await page.getByRole('button',{name:'私人資料',exact:true}).click();await expect(page.getByText('尚無可讀取的私人資料。')).toBeVisible();await expect(page.getByText('DEMO-FIRST-SEAT')).toHaveCount(0);await expect(page.getByText('DEMO-FIRST-CODE')).toHaveCount(0);
  expect(mock.blocked).toEqual([]);
 });
});

test.describe('home local day',()=>{
 test.use({clockTime:'2027-01-15T15:30:00Z'});
 test('home shows own locally dated ticket even outside itinerary date range',async({page,mock})=>{
 const trip=mock.tables.trips.find(t=>t.id===id(41))!;trip.start_date='2027-01-17';trip.end_date='2027-01-20';
 mock.tables.wallet_items.push({id:id(890),trip_id:id(41),title:'合成行前當地票',category:'ticket',created_by:id(22),version:1,use_local:'2027-01-16T08:30',tz:'Asia/Seoul',reservation_status:'reserved',payment_status:'unpaid',ticket_status:'received'});
 mock.tables.wallet_item_holders.push({wallet_item_id:id(890),member_id:id(22)});
 await page.goto('/');await expect(page.getByTestId('travel-today')).toContainText('合成行前當地票');expect(mock.blocked).toEqual([]);
});
});
