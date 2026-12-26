import { openExpense } from './expense-entry';
import { openPlanManagement, placeCandidate, showBoard, selectPlanDestination } from './plan-controls';
import {expect,type Page} from '@playwright/test';
export async function destinationsFlow(page:Page,trip:string,relogin:()=>Promise<void>){
 await page.goto(`/trip/${trip}/plan`);
 await page.getByRole('button',{name:'設定',exact:true}).click();
 await page.getByRole('button',{name:'編輯目的地與 Day 0',exact:true}).click();
 await page.getByLabel('全旅程從 Day 0 開始（所有裝置共用）',{exact:true}).check();
 for(const [i,s] of [{country:'韓國',city:'首爾',start_date:'2027-01-16',end_date:'2027-01-18',language:'ko',timezone:'Asia/Seoul',lat:'37.5665',lng:'126.978',currency:'KRW'},{country:'日本',city:'東京',start_date:'2027-01-18',end_date:'2027-01-20',language:'ja',timezone:'Asia/Tokyo',lat:'35.6762',lng:'139.6503',currency:'JPY'}].entries()){
  await page.getByRole('button',{name:'新增目的地',exact:true}).click();
  for(const [k,label] of Object.entries({country:'國家',city:'城市',start_date:'開始日期',end_date:'結束日期',language:'語言',timezone:'時區',lat:'緯度',lng:'經度'}))await page.getByLabel(`目的地 ${i+1} ${label}`,{exact:true}).fill(s[k as keyof typeof s]);
  await page.getByLabel(`目的地 ${i+1} 幣別`,{exact:true}).selectOption(s.currency);
 }
 await page.getByRole('button',{name:'儲存目的地',exact:true}).click();
 await expect(page.getByText('目的地已儲存',{exact:true})).toBeVisible();
 await expect(page.getByLabel('從 Day 0 開始計算',{exact:true})).toBeChecked();
 await page.getByRole('button',{name:'關閉視窗',exact:true}).click();
 await selectPlanDestination(page,'1');
 await page.getByRole('button',{name:'設定',exact:true}).click();
 await page.getByText('地圖與地區資料',{exact:true}).click();
 await expect(page.locator('[data-destination-defaults]')).toContainText('ja · JPY · Asia/Tokyo');
 await page.getByRole('button',{name:'關閉視窗',exact:true}).click();
 await expect(page.locator('[data-destination-map]')).toHaveAttribute('data-destination-map','35.6762,139.6503');
 await openPlanManagement(page.getByRole('region',{name:'候選與方案'}));await page.getByLabel('新方案名稱',{exact:true}).fill('B06 跨國方案');
 await page.getByRole('button',{name:'建立方案',exact:true}).click();
 await expect(page.getByRole('group',{name:'目前方案',exact:true}).getByRole('button',{pressed:true})).toHaveAccessibleName(/B06 跨國方案/);
 await page.getByRole('button',{name:'新增候選',exact:true}).click();
 await expect(page.getByLabel('候選幣別',{exact:true})).toHaveValue('JPY');
 await page.getByLabel('候選名稱',{exact:true}).fill('B06 未定散步');
 await page.getByLabel('預估價格',{exact:true}).fill('800');
 await page.getByRole('button',{name:'儲存候選',exact:true}).click();
 await expect(page.getByText('B06 未定散步',{exact:true})).toBeVisible();
 await placeCandidate(page,page.getByTestId(/^candidate-/),0);
 await showBoard(page);await expect(page.getByRole('region',{name:'時間未定行程',exact:true})).toContainText('B06 未定散步');
 await expect(page.getByRole('region',{name:'時間未定行程',exact:true})).not.toContainText('08:00');
 await page.reload();
 await page.getByRole('button',{name:'設定',exact:true}).click();
 await expect(page.getByLabel('從 Day 0 開始計算',{exact:true})).toBeChecked();
 await page.getByRole('button',{name:'關閉視窗',exact:true}).click();
 await showBoard(page);await expect(page.getByRole('region',{name:'時間未定行程',exact:true})).toContainText('時間未定');
 await page.goto(`/trip/${trip}/expense`);
 await page.locator('.expense-destination > summary').click();
 await page.getByLabel('目前目的地',{exact:true}).selectOption('1');
 await openExpense(page);
 await expect(page.getByLabel('支出幣別',{exact:true})).toHaveValue('JPY');
 // A fresh authenticated session has no device Day 0 preference.
 await page.goto(`/trip/${trip}/plan`);
 await relogin();
 await page.goto(`/trip/${trip}/plan`);
 await page.getByRole('button',{name:'設定',exact:true}).click();
 await expect(page.getByLabel('從 Day 0 開始計算',{exact:true})).toBeChecked();
 await page.getByRole('button',{name:'關閉視窗',exact:true}).click();
 await expect(page.getByLabel('目前目的地',{exact:true})).toContainText('韓國／首爾');
 await expect(page.getByLabel('目前目的地',{exact:true})).toContainText('日本／東京');
 await showBoard(page);await expect(page.getByRole('region',{name:'時間未定行程',exact:true})).toContainText('B06 未定散步');
 await page.goto(`/trip/${trip}`);
 await expect(page.getByRole('button',{name:/Day 0/})).toBeVisible();
 await expect(page.locator('.detail-stop').filter({hasText:'B06 未定散步'}).locator('.detail-time')).toContainText('時間未定');
}
