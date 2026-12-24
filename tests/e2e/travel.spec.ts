import { test, expect, id } from './mock';
const travelTables=['flight_segments','lodging_stays','transport_segments','wallet_items','booking_private_details','flight_segment_passengers','lodging_stay_members','wallet_item_holders','travel_preparation_status'];
test.describe('travel flag off',()=>{
 test('existing trip never queries the new tables',async({page,mock})=>{
  for(const row of mock.tables.trip_itinerary) if(row.trip_id===id(41)){row.lat=null;row.lng=null;}
  const requests:string[]=[];page.on('request',request=>requests.push(new URL(request.url()).pathname.split('/').at(-1)!));
  await page.goto(`/trip/${id(41)}`);
  await expect(page.getByRole('button',{name:'新增行程',exact:true})).toBeVisible();
  await expect(page.getByTestId('travel-today')).toHaveCount(0);
  await page.goto(`/trip/${id(41)}/wallet`);
  await expect(page.getByText('旅行票夾尚未啟用')).toBeVisible();
  expect(requests.filter(name=>travelTables.includes(name))).toEqual([]);
  expect(mock.blocked).toEqual([]);
 });
});
test.describe('travel flag on',()=>{
 test.use({baseURL:`http://127.0.0.1:${process.env.TRIP_TRAVEL_E2E_PORT}`,clockTime:'2027-01-16T00:00:00Z'});
 test('add flight, lodging, own ticket and open from today; version conflict is visible',async({page,mock},info)=>{
  test.setTimeout(90_000);
  for(const row of mock.tables.trip_itinerary) if(row.trip_id===id(41)){row.lat=null;row.lng=null;}
  const trip=mock.tables.trips.find(t=>t.id===id(41))!;trip.start_date='2027-01-16';trip.end_date='2027-01-20';
  mock.tables.trip_itinerary.push({id:id(888),trip_id:id(41),day:1,start_time:'09:30:00',end_time:null,location:'合成河畔散步',transport_type:'步行',item_type:'activity',note:null,map_url:null});
  await page.goto(`/trip/${id(41)}/wallet`);
  await expect(page.getByRole('heading',{name:'旅行票夾',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'新增航班',exact:true}).click();
  await page.getByLabel('航班編號').fill('DEMO101');await page.getByLabel('出發機場').fill('TPE');await page.getByLabel('抵達機場').fill('ICN');
  await page.getByLabel('出發當地時間').fill('2027-01-16T10:00');await page.getByLabel('抵達當地時間').fill('2027-01-16T13:30');
  await page.getByRole('button',{name:'儲存航班',exact:true}).click();
  await expect(page.getByRole('heading',{name:/DEMO101/})).toBeVisible();
  await expect(page.getByText('飛行 150 分鐘')).toBeVisible();
  await expect(page.getByText('2027-01-16 10:00 Asia/Taipei',{exact:true})).toBeVisible();
  await expect(page.getByText('→ 2027-01-16 13:30 Asia/Seoul',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'新增住宿',exact:true}).click();
  await page.getByLabel('住宿名稱').fill('範例河畔旅店');await page.getByLabel('當地地址').fill('合成路 18 號');
  await page.getByLabel('地圖連結').fill('https://example.test/demo-map');
  await page.getByLabel('入住當地時間').fill('2027-01-16T15:00');await page.getByLabel('退房當地時間').fill('2027-01-18T11:00');
  await page.getByRole('button',{name:'儲存住宿',exact:true}).click();
  await expect(page.getByRole('heading',{name:'🏨 範例河畔旅店'})).toBeVisible();
  await expect(page.getByText('2027-01-16 15:00 → 2027-01-18 11:00 Asia/Seoul',{exact:true})).toBeVisible();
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
  await expect(page.getByText('2027-01-16 14:00 Asia/Seoul',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:/合成展館入場券.*開啟票券/}).click();
  await page.getByRole('button',{name:'編輯自己的私人資料'}).click();
  await page.getByLabel('訂位代碼').fill('DEMO-ONLY-ME');await page.getByLabel('座位',{exact:true}).fill('12A');
  await page.getByLabel('票券網址').fill('https://example.test/demo-ticket');
  await page.getByRole('button',{name:'儲存私人資料'}).click();await expect(page.getByText('DEMO-ONLY-ME',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'關閉',exact:true}).click();
  await expect(page.getByText('DEMO-ONLY-ME')).toHaveCount(0);
  // Simulate an editor changing the version between this client's list and save.
  await page.getByRole('button',{name:'編輯票券',exact:true}).click();
  mock.tables.wallet_items[0].version=2;
  await page.getByLabel('票券名稱').fill('不應覆蓋的名稱');await page.getByRole('button',{name:'儲存票券',exact:true}).click();
  await expect(page.locator('form').getByRole('alert')).toContainText('資料已被他人更新，請重新整理');
  await page.getByRole('button',{name:'取消',exact:true}).click();
  await page.getByLabel('篩選類別').selectOption('flight');await expect(page.getByRole('heading',{name:'合成展館入場券',exact:true})).toHaveCount(0);
  await page.getByLabel('篩選類別').selectOption('ticket');await expect(page.getByRole('heading',{name:'合成展館入場券',exact:true})).toBeVisible();
  if(info.project.name==='desktop-chromium') { await page.setViewportSize({width:390,height:844});await page.screenshot({path:'docs/screenshots/phase2-travel-wallet.png'}); }
  await page.getByRole('link',{name:'← 返回旅程'}).click();
  const today=page.getByTestId('travel-today');await expect(today).toBeVisible();
  await expect(today).toContainText('範例河畔旅店');await expect(today).toContainText('合成河畔散步');await expect(today).toContainText('DEMO101');
  await expect(today).not.toContainText('DEMO-ONLY-ME');
  if(info.project.name==='desktop-chromium') { await today.scrollIntoViewIfNeeded();await page.screenshot({path:'docs/screenshots/phase2-travel-today.png'}); }
  await today.getByRole('button',{name:/合成展館入場券/}).click();await expect(page.getByText('DEMO-ONLY-ME',{exact:true})).toBeVisible();
  expect(mock.writes.filter(w=>w.table==='flight_segments'&&w.method==='POST')).toHaveLength(1);
  expect(mock.tables.wallet_items[0].ref_id).toBe(mock.tables.flight_segments[0].id);
  expect(mock.tables.transport_segments[0].mode).toBe('walk');
  expect(mock.tables.booking_private_details[0].shared_with).toEqual([]);
  expect(mock.writes.filter(w=>w.table==='wallet_items'&&w.method==='PATCH')[0].query).toContain('version=eq.1');
  expect(mock.blocked).toEqual([]);
 });
 test('another member cannot get a private ticket or its details in API responses',async({page,mock})=>{
  mock.tables.wallet_items.push({id:id(810),trip_id:id(41),title:'其他人的私人票券',category:'ticket',created_by:id(23),version:1,use_local:'2027-01-16T14:00',tz:'Asia/Seoul',reservation_status:'reserved',payment_status:'unpaid',ticket_status:'received'});
  mock.tables.wallet_item_holders.push({wallet_item_id:id(810),member_id:id(23)});
  mock.tables.booking_private_details.push({id:id(820),owner_member_id:id(23),ref_type:'wallet_item',ref_id:id(810),booking_code:'DEMO-OTHER-PRIVATE',shared_with:[],version:1});
  const bodies:unknown[]=[];
  page.on('response',async response=>{if(response.url().includes('/rest/v1/wallet_items')) bodies.push(await response.json());});
  await page.goto(`/trip/${id(41)}/wallet`);await expect(page.getByText('沒有符合條件的票券')).toBeVisible();
  await expect(page.getByText('其他人的私人票券')).toHaveCount(0);
  const result=await page.evaluate(async (ref)=>{
   const session=JSON.parse(localStorage.getItem('sb-127-auth-token')!);
   return await fetch(`http://127.0.0.1:54321/rest/v1/booking_private_details?ref_id=eq.${ref}`,{headers:{authorization:`Bearer ${session.access_token}`}}).then(r=>r.json());
  },id(810));
  expect(result).toEqual([]);expect(bodies).toEqual([[]]);expect(mock.blocked).toEqual([]);
 });
});
