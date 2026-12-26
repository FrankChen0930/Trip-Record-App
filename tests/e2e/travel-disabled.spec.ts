import { test, expect, id } from './mock';
const travelTables=['flight_segments','lodging_stays','transport_segments','wallet_items','booking_private_details','flight_segment_passengers','lodging_stay_members','wallet_item_holders','travel_preparation_status'];
test.describe('travel flag off',()=>{
 test('existing trip never queries the new tables',async({page,mock})=>{
  for(const row of mock.tables.trip_itinerary) if(row.trip_id===id(41)){row.lat=null;row.lng=null;}
  const requests:string[]=[];page.on('request',request=>requests.push(new URL(request.url()).pathname.split('/').at(-1)!));
  await page.goto(`/trip/${id(41)}`);
  await expect(page.getByRole('button',{name:'新增行程 · 加行程',exact:true})).toBeVisible();
  await expect(page.getByTestId('travel-today')).toHaveCount(0);
  await page.goto(`/trip/${id(41)}/wallet`);
  await expect(page.getByText('旅行票夾尚未啟用')).toBeVisible();
  expect(requests.filter(name=>travelTables.includes(name))).toEqual([]);
  expect(mock.blocked).toEqual([]);
 });
});
