import { test, expect, id } from './mock';
test.use({ baseURL: `http://127.0.0.1:${process.env.TRIP_E2E_TRAVEL_PORT}` });
for(const total of [3,4]) test(`meal shared by three of ${total} keeps amount-first steps`,async({page,mock})=>{
  // Synthetic roster in the already accessible group, separate from the real local trial.
  const group=id(11);
  mock.tables.group_members=mock.tables.group_members.filter(row=>row.group_id!==group);
  for(const member of [22,23,21,20].slice(0,total)) mock.tables.group_members.push({id:id(990+member),group_id:group,member_id:id(member)});
  await page.goto(`/trip/${id(41)}`);
  let taps=0;
  await page.getByRole('link',{name:'記一筆',exact:true}).click();taps++;
  const dialog=page.getByRole('dialog');
  await dialog.getByPlaceholder('0',{exact:true}).fill('300');
  await dialog.getByPlaceholder('例如：晚餐、油錢').fill('合成三人餐費');
  await dialog.getByRole('radiogroup',{name:'支出分類',exact:true}).getByRole('radio',{name:'餐飲',exact:true}).click();taps++;
  await dialog.getByRole('radiogroup',{name:'代墊成員',exact:true}).getByRole('radio',{name:'FixtureShared',exact:true}).click();taps++;
  if(total===4){await dialog.getByRole('button',{name:'FixtureAdmin',exact:true}).click();taps++;}
  await dialog.getByRole('button',{name:'儲存',exact:true}).click();taps++;
  await expect(page.getByRole('heading',{name:'合成三人餐費',exact:true})).toBeVisible();
  const body=mock.writes.find(row=>row.table==='trip_expenses'&&row.method==='POST')!.body as Array<{participants:string[];amount:number}>;
  expect(body[0].participants).toHaveLength(3);expect(body[0].amount).toBe(300);
  expect(taps).toBe(total===4?5:4);
});
