import { test, expect, id } from './mock';
test('AI 匯入旗標預設關閉時隱藏入口',async({page})=>{
 await page.goto(`/trip/${id(41)}`);
 await expect(page.getByRole('heading',{level:1})).toBeVisible();
 await page.getByRole('button',{name:'更多',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'更多',exact:true})).toBeVisible();
 await expect(page.getByRole('link',{name:'AI 匯入',exact:true})).toHaveCount(0);
 await page.goto(`/trip/${id(41)}/import`);
 await expect(page.getByRole('heading',{name:'AI 批次匯入'})).toHaveCount(0);
});
