import { expenseEntry, openExpense } from '../helpers/expense-entry';
import { openPlanManagement, placeCandidate, choosePlan } from '../helpers/plan-controls';
import { test, expect } from '@playwright/test';
import { makeFixture, signIn, logout, shot, localStatus, saveMarker, dataSnapshot, preventExternalTraffic } from './support';
import { sql } from '../../scripts/local/common.mjs';
import { literal as q, snapshotFingerprint } from '../../scripts/local/verify-support.mjs';
import { fixedItineraryZone } from '../../features/travel/today-status';
import { localDate } from '../../features/travel/selection';

test('K01 → K02 → K03 / retained real Korea trip',async({page})=>{
  test.setTimeout(240_000);
  const startedAt=new Date().toISOString(),f=await makeFixture(),s=localStatus();
  const name=`LOCAL 韓國行 ${f.trip.slice(0,8)}`,candidate='合成弘大咖啡',expense='合成韓元晚餐',ticket='合成今日入場券';
  // A new fixture has no destination segments, stays or flights. Read the same
  // persisted zone as TodayCard instead of assuming a Korean trip uses Seoul.
  const fixtureTrip=dataSnapshot(f.trip).trip;
  const zone=fixedItineraryZone(fixtureTrip.start_timezone,new Date());
  const date=localDate(new Date(),zone);
  // Fixture setup only. All K01–K03 actions below use the actual browser UI.
  sql(s.DB_URL,`update trips set name=${q(name)},base_currency='KRW',start_date=${q(date)}::date,end_date=${q(date)}::date+3 where id=${q(f.trip)};`);
  await preventExternalTraffic(page);await signIn(page,f.owner);await shot(page,'korea-login');
  await test.step('K01 candidates, votes, independent plans and choosing',async()=>{
    await page.goto(`/trip/${f.trip}/plan`);const panel=page.getByRole('region',{name:'候選與方案'});
    await openPlanManagement(page.getByRole('region',{name:'候選與方案'}));await panel.getByLabel('新方案名稱').fill('A');await panel.getByRole('button',{name:'建立方案',exact:true}).click();
    await expect(panel.getByRole('group',{name:'目前方案',exact:true}).getByRole('button',{pressed:true})).toHaveAccessibleName(/A（正式）/);await shot(page,'korea-k01-plan-a');
    await panel.getByRole('button',{name:'新增候選',exact:true}).click();await page.getByLabel('候選名稱',{exact:true}).fill(candidate);
    await page.getByRole('radiogroup',{name:'候選分類'}).getByRole('radio',{name:'咖啡與甜點',exact:true}).click();await page.getByLabel('預估價格',{exact:true}).fill('0');
    await page.getByRole('button',{name:'儲存候選',exact:true}).click();
    const card=panel.getByTestId(/^candidate-/);await expect(card).toContainText(candidate);await shot(page,'korea-k01-candidate');
    await card.getByRole('radiogroup',{name:`${candidate} 我的意見`}).getByRole('radio',{name:'必去',exact:true}).click();await expect(card).toContainText('已投 1／2');await shot(page,'korea-k01-vote');
    await logout(page);await signIn(page,f.member);await page.goto(`/trip/${f.trip}/plan`);
    await card.getByRole('radiogroup',{name:`${candidate} 我的意見`}).getByRole('radio',{name:'都可以',exact:true}).click();await expect(card).toContainText('已投 2／2');
    await logout(page);await signIn(page,f.owner);await page.goto(`/trip/${f.trip}/plan`);
    await panel.getByLabel('顯示已安排').check();await placeCandidate(page,card);await expect(card).toContainText('已安排 1 次');
    await openPlanManagement(page.getByRole('region',{name:'候選與方案'}));await panel.getByLabel('新方案名稱').fill('B');await panel.getByRole('button',{name:'建立方案',exact:true}).click();
    await placeCandidate(page,card);await expect(card).toContainText('已安排 1 次');await shot(page,'korea-k01-two-plans');
    await panel.getByRole('button',{name:'比較方案'}).click();await choosePlan(page,'B');
    await expect(panel.getByRole('group',{name:'目前方案',exact:true}).getByRole('button',{pressed:true})).toHaveAccessibleName(/B（正式）/);await shot(page,'korea-k01-choose');
    await page.reload();await expect(panel.getByRole('group',{name:'目前方案',exact:true}).getByRole('button',{pressed:true})).toHaveAccessibleName(/B（正式）/);
    const snap=dataSnapshot(f.trip);expect(snap.plans).toHaveLength(2);expect(snap.votes).toHaveLength(2);expect(snap.candidates).toHaveLength(1);
  });
  await test.step('K02 own ticket, today, KRW expense and footprint',async()=>{
    await page.goto(`/trip/${f.trip}/wallet`);await page.getByRole('button',{name:'新增票券',exact:true}).click();
    await page.getByLabel('票券名稱').fill(ticket);await page.getByLabel('票券類別').selectOption('ticket');await page.getByLabel('使用當地時間').fill(date+'T14:00');
    await page.getByLabel('當地時區',{exact:true}).fill(zone);
    await page.getByLabel('預約狀態').selectOption('reserved');await page.getByRole('button',{name:'儲存票券',exact:true}).click();
    await expect(page.getByRole('region',{name:'我的票券'})).toContainText(ticket);await shot(page,'korea-k02-own-ticket');
    await page.getByRole('button',{name:new RegExp(ticket+'.*查看詳情')}).click();await page.getByRole('button',{name:'編輯自己的私人資料'}).click();
    await page.getByLabel('座位',{exact:true}).fill('LOCAL-12A');await page.getByRole('button',{name:'儲存私人資料'}).click();await expect(page.getByText('LOCAL-12A',{exact:true})).toBeVisible();await shot(page,'korea-k02-private-ticket');
    await page.getByRole('button',{name:'關閉',exact:true}).click();await page.goto(`/trip/${f.trip}`);
    await expect(page.getByTestId('travel-today')).toContainText(ticket);await expect(page.getByTestId('travel-today')).not.toContainText('LOCAL-12A');await shot(page,'korea-k02-today');
    await page.goto(`/trip/${f.trip}/expense`);await openExpense(page);const modal=page.locator('.modal-content');
    await modal.getByPlaceholder('例如：晚餐、油錢').fill(expense);await modal.getByRole('combobox',{name:'支出幣別'}).selectOption('KRW');
    await modal.getByPlaceholder('0',{exact:true}).fill('12000');
    await modal.getByRole('radiogroup',{name:'代墊成員',exact:true}).getByRole('radio',{name:f.member.nickname,exact:true}).click();
    await modal.getByRole('button',{name:'儲存',exact:true}).click();await expect(page.getByRole('heading',{name:expense,exact:true})).toBeVisible();
    await expect(page.getByRole('region',{name:'多幣別總額'})).toContainText('KRW');await shot(page,'korea-k02-krw-expense');
    await page.goto(`/trip/${f.trip}`);const daily=page.getByRole('region',{name:'實際造訪'});
    await daily.getByRole('button',{name:'確認本日造訪'}).click();await expect(daily).toContainText('已新增 1 筆造訪');
    await daily.getByRole('button',{name:'確認本日造訪'}).click();await expect(daily).toContainText('已新增 0 筆造訪');await shot(page,'korea-k02-footprint');
    await logout(page);await signIn(page,f.owner);await page.goto(`/trip/${f.trip}`);await expect(daily).toContainText('1 處地點 · 1 次造訪');
  });
  await test.step('K03 settle, complete, archive and reasoned reopen',async()=>{
    await page.goto(`/trip/${f.trip}/expense`);const settlement=page.getByRole('region',{name:'多幣別結算'});
    await settlement.getByRole('button',{name:'清帳',exact:true}).click();await page.getByRole('button',{name:'確清帳',exact:true}).click();
    await expect(settlement).toContainText('目前帳目已平清');await page.reload();await expect(settlement).toContainText('目前帳目已平清');await shot(page,'korea-k03-settle');
    const settings=page.getByRole('region',{name:'旅程狀態'});
    for(const [button,state,reason,file] of [
      ['完成旅程','已完成','LOCAL 帳目確認','complete'],['封存旅程','已封存','LOCAL 封存','archive'],['重開至整理中','整理中','LOCAL 補登','reopen'],
    ]) {
      await page.goto(`/trip/${f.trip}/settings`);await settings.getByLabel('狀態變更原因').fill(reason);
      await settings.getByRole('button',{name:button,exact:true}).click();await expect(settings.getByText(state,{exact:true})).toBeVisible();await shot(page,`korea-k03-${file}`);
      await page.reload();await expect(settings.getByText(state,{exact:true})).toBeVisible();
      if(file==='complete'){await page.goto(`/trip/${f.trip}/expense`);await expect(expenseEntry(page)).toBeDisabled();}
    }
    await logout(page);await signIn(page,f.owner);await page.goto(`/trip/${f.trip}/settings`);await expect(settings.getByText('整理中',{exact:true})).toBeVisible();await shot(page,'korea-k03-login-persistence');
  });
  const snap=dataSnapshot(f.trip);expect(snap.expenses).toHaveLength(2);expect(snap.visits).toHaveLength(1);
  // The trip starts today, so the date-driven planning -> ongoing step is recorded too (A10).
  const states=[...snap.events].sort((a:{version:number},b:{version:number})=>a.version-b.version).map((e:{from_state:string;to_state:string})=>`${e.from_state}>${e.to_state}`);
  expect(states).toEqual(['planning>ongoing','ongoing>completed','completed>archived','archived>wrap_up']);
  saveMarker({schema:1,layer:'c',api:s.API_URL,trip:f.trip,group:f.group,user:f.owner.user,member:f.owner.member,email:f.owner.email,name,candidate,expense,ticket,startedAt,finishedAt:new Date().toISOString(),state:'wrap_up',fingerprint:snapshotFingerprint(snap)});
  // Deliberately keep this trip, its synthetic accounts and all K01–K03 data.
  console.log(`LOCAL_KOREA_KEPT trip=${f.trip}`);
});
