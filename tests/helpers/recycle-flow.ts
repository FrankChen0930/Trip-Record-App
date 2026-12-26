import { openPlanManagement, placeCandidate, choosePlan } from './plan-controls';
import {expect,type Page} from '@playwright/test';
// Shared UI contract: both mock and real-stack suites perform the same actions.
export async function recycleFlow(page:Page,trip:string,relogin:()=>Promise<void>) {
 await page.goto(`/trip/${trip}/plan`);
 const panel=page.getByRole('region',{name:'候選與方案'});
 await openPlanManagement(page.getByRole('region',{name:'候選與方案'}));await panel.getByLabel('新方案名稱').fill('C08 A');await panel.getByRole('button',{name:'建立方案',exact:true}).click();
 await expect(panel.getByRole('group',{name:'目前方案',exact:true}).getByRole('button',{pressed:true})).toHaveAccessibleName(/C08 A（正式）/);
 await panel.getByRole('button',{name:'新增候選',exact:true}).click();
 await page.getByLabel('候選名稱',{exact:true}).fill('C08 復原咖啡');await page.getByRole('radiogroup',{name:'候選分類'}).getByRole('radio',{name:'咖啡與甜點',exact:true}).click();
 await page.getByRole('button',{name:'儲存候選',exact:true}).click();
 const card=panel.getByTestId(/^candidate-/).filter({hasText:'C08 復原咖啡'});
 await card.getByText('更多',{exact:true}).click();await card.getByRole('button',{name:'刪除候選 C08 復原咖啡：移至回收桶',exact:true}).click();await expect(card).toHaveCount(0);
 await page.getByRole('button').filter({has:page.locator('svg.lucide-menu')}).click();
 await page.getByRole('link',{name:'回收桶與版本',exact:true}).click();
 await expect(page.getByText('復原期限：',{exact:false})).toBeVisible();await page.reload();
 await page.getByRole('button',{name:'復原 C08 復原咖啡',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'確認復原',exact:true}).click();await expect(page.getByText('回收桶目前是空的')).toBeVisible();
 await relogin();await page.goto(`/trip/${trip}/plan`);await expect(card).toBeVisible();
 await placeCandidate(page,card);
 await panel.getByLabel('顯示已安排').check();await expect(card).toContainText('已安排 1 次');
 await panel.getByRole('button',{name:'移除此安排',exact:true}).click();await expect(card).not.toContainText('已安排');
 await page.goto(`/trip/${trip}/recycle`);await page.getByRole('button',{name:'復原 C08 復原咖啡',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'確認復原',exact:true}).click();await expect(page.getByText('回收桶目前是空的')).toBeVisible();
 await page.goto(`/trip/${trip}/plan`);await panel.getByLabel('顯示已安排').check();await expect(card).toContainText('已安排 1 次');
 await openPlanManagement(page.getByRole('region',{name:'候選與方案'}));await panel.getByLabel('新方案名稱').fill('C08 B');await panel.getByRole('button',{name:'建立方案',exact:true}).click();
 await expect(panel.getByRole('group',{name:'目前方案',exact:true}).getByRole('button',{pressed:true})).toHaveAccessibleName(/C08 B/);await panel.getByRole('button',{name:'比較方案',exact:true}).click();
 await choosePlan(page,'C08 B');await expect(panel.getByRole('group',{name:'目前方案',exact:true}).getByRole('button',{pressed:true})).toHaveAccessibleName(/C08 B（正式）/);
 await page.goto(`/trip/${trip}/recycle`);await page.getByRole('button',{name:/^復原版本 /}).first().click();
 await page.getByRole('button',{name:'確認復原',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.getByText('復原版本',{exact:false}).first()).toBeVisible();
 await relogin();await page.goto(`/trip/${trip}/plan`);await panel.getByLabel('顯示已安排').check();
 await expect(panel.getByRole('group',{name:'目前方案',exact:true}).getByRole('button',{pressed:true})).toHaveAccessibleName(/復原/);await expect(card).toContainText('已安排 1 次');
}

export async function recyclePersonalRows(page:Page,trip:string,relogin:()=>Promise<void>) {
 await page.goto(`/trip/${trip}/memo`);await expect(page.getByText('C08 共用筆記內容',{exact:true})).toBeVisible();
 const deleted=page.waitForResponse(r=>r.url().endsWith('/rest/v1/rpc/app_recycle_write'));
 await page.getByRole('button',{name:'刪除備忘錄',exact:true}).click();expect((await deleted).ok()).toBe(true);
 await expect(page.getByText('C08 共用筆記內容',{exact:true})).toHaveCount(0);
 await page.goto(`/trip/${trip}/expense`);await page.locator('.expense-row').filter({hasText:'C08 未付款支出'}).getByText('更多',{exact:true}).click();await page.getByRole('button',{name:'刪除支出 C08 未付款支出',exact:true}).click();
 await page.locator('.confirm-dialog').getByRole('button',{name:'刪除',exact:true}).click();
 await expect(page.getByRole('heading',{name:'C08 未付款支出',exact:true})).toHaveCount(0);
 await page.goto(`/trip/${trip}/wallet`);await page.locator('.travel-ticket').filter({hasText:'C08 未付款票券'}).getByText('更多',{exact:true}).click();await page.getByRole('button',{name:'刪除票券 C08 未付款票券',exact:true}).click();
 await expect(page.getByRole('heading',{name:'C08 未付款票券',exact:true})).toHaveCount(0);
 await relogin();await page.goto(`/trip/${trip}/recycle`);await page.reload();
 for(const title of ['C08 共用筆記','C08 未付款支出','C08 未付款票券']) {
  await page.getByRole('button',{name:`復原 ${title}`,exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'確認復原',exact:true}).click();await expect(page.getByRole('button',{name:`復原 ${title}`,exact:true})).toHaveCount(0);
 }
 await page.goto(`/trip/${trip}/memo`);await expect(page.getByText('C08 共用筆記內容',{exact:true})).toBeVisible();
 await page.goto(`/trip/${trip}/expense`);await expect(page.getByRole('heading',{name:'C08 未付款支出',exact:true})).toBeVisible();
 await page.goto(`/trip/${trip}/wallet`);await expect(page.getByRole('heading',{name:'C08 未付款票券',exact:true})).toBeVisible();
}
