import {expect,type Page} from '@playwright/test';
export async function openPreferences(page:Page){await page.getByRole('button',{name:'設定',exact:true}).click();await page.getByText('旅遊偏好設定',{exact:true}).click();}
export async function preferencesFlow(page:Page,trip:string,relogin:()=>Promise<void>){
 await page.goto(`/trip/${trip}/plan`);await openPreferences(page);
 await page.getByRole('button',{name:'編輯個人預設',exact:true}).click();
 await page.getByLabel('節奏',{exact:true}).fill('慢遊');
 await page.getByLabel('飲食需求',{exact:true}).fill('B07 私人飲食');
 await page.getByRole('button',{name:'儲存個人預設',exact:true}).click();
 await expect(page.getByRole('form',{name:'個人預設表單'})).toHaveCount(0);
 await page.getByRole('button',{name:'編輯本次偏好',exact:true}).click();
 await page.getByLabel('節奏',{exact:true}).fill('緊湊');
 await page.getByLabel('分享節奏',{exact:true}).check();
 await page.getByRole('button',{name:'儲存本次偏好',exact:true}).click();
 const shared=page.getByRole('region',{name:'同行者分享的偏好'});
 await expect(shared).toContainText('緊湊');await expect(shared).not.toContainText('B07 私人飲食');
 await page.reload();await openPreferences(page);await expect(shared).toContainText('緊湊');
 await relogin();await page.goto(`/trip/${trip}/plan`);await openPreferences(page);
 await expect(shared).toContainText('緊湊');
 await page.getByRole('button',{name:'編輯個人預設',exact:true}).click();
 await expect(page.getByLabel('節奏',{exact:true})).toHaveValue('慢遊');
 await expect(page.getByLabel('飲食需求',{exact:true})).toHaveValue('B07 私人飲食');
 await page.getByRole('button',{name:'取消偏好編輯',exact:true}).click();
}
export async function inspectSharedPreferences(page:Page,trip:string){
 await page.goto(`/trip/${trip}/plan`);await openPreferences(page);
 await expect(page.getByRole('region',{name:'同行者分享的偏好'})).toContainText('緊湊');
 await expect(page.getByLabel('我的有效偏好',{exact:true})).not.toContainText('B07 私人飲食');
 await expect(page.getByRole('region',{name:'同行者分享的偏好'})).not.toContainText('B07 私人飲食');
 await page.getByRole('button',{name:'編輯個人預設',exact:true}).click();
 await expect(page.getByLabel('飲食需求',{exact:true})).toHaveValue('');
 await page.getByRole('button',{name:'取消偏好編輯',exact:true}).click();
}
