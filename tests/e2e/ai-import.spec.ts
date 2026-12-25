import { readFileSync } from 'node:fs';
import { test, expect, id } from './mock';
test('手機 MOCK 匯入韓國範例、確認、收據與撤銷',async({page,mock})=>{
 test.setTimeout(90_000);
 const example=JSON.parse(readFileSync('docs/ai-import/EXAMPLE_KOREA_TRIP.json','utf8'));
 example.target={type:'trip',id:id(41)};
 await page.goto(`/trip/${id(41)}/import`);
 await expect(page.getByText('預覽模式：尚未連接正式資料',{exact:true})).toBeVisible();
 await page.getByLabel('貼上 JSON').fill(JSON.stringify(example));
 await page.getByRole('button',{name:'驗證並預覽'}).click();
 await expect(page.getByRole('heading',{name:'匯入預覽',exact:true})).toBeVisible();
 // Synthetic list container is deliberately not granted by the MOCK authorizer.
 await expect(page.getByLabel('選取 list-entry')).toBeDisabled();
 await page.getByLabel('選取 note',{exact:true}).uncheck();
 await page.getByLabel('選取 note',{exact:true}).check();
 await page.getByRole('button',{name:'確認所選項目'}).click();
 await expect(page.getByRole('dialog')).toContainText('現在寫入 MOCK');
 await page.getByRole('button',{name:'套用至 MOCK'}).click();
 await expect(page.getByRole('heading',{name:'匯入收據',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'撤銷批次'}).click();
 await expect(page.getByText(/撤銷完成：/)).toBeVisible();
 expect(mock.writes).toEqual([]);
});
