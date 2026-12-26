import {expect,type Page} from '@playwright/test';
export async function transportFlow(page:Page,trip:string,relogin:()=>Promise<void>){
 await page.goto(`/trip/${trip}`);
 await page.getByRole('button',{name:'新增行程 · 加行程',exact:true}).click();
 await page.getByPlaceholder('地點 (例: 騎車90分鐘 / 台中隨興)').fill('B12 서울역 未選交通');
 await expect(page.getByLabel('交通方式',{exact:true})).toHaveValue('交通未定');
 await page.getByRole('button',{name:'儲存行程',exact:true}).click();
 await expect(page.locator('.modal-overlay')).toHaveCount(0);
 const stop=page.locator('.detail-stop').filter({hasText:'B12 서울역 未選交通'});
 await expect(stop).toContainText('交通未定');await expect(stop).not.toContainText('機車');
 await page.reload();await expect(stop).toContainText('交通未定');
 await page.goto(`/trip/${trip}/wallet`);
 await page.getByRole('button',{name:'新增交通',exact:true}).click();
 await expect(page.getByLabel('交通方式',{exact:true})).toHaveValue('unknown');
 await expect(page.getByRole('group',{name:'路段 1',exact:true})).toHaveCount(0);
 await page.getByLabel('交通方式',{exact:true}).selectOption('metro');
 await page.getByRole('button',{name:'儲存交通',exact:true}).click();
 await expect(page.locator('.modal-overlay')).toHaveCount(0);
 await expect(page.getByRole('heading',{name:/捷運／地鐵/})).toBeVisible();
 await page.getByRole('button',{name:'新增交通',exact:true}).click();
 await page.getByLabel('交通方式',{exact:true}).selectOption('train');
 await page.getByLabel('詳細交通',{exact:true}).check();
 const modes=['walk','train','transfer','train','wait'],minutes=[5,25,7,30,3];
 for(let i=0;i<modes.length;i++){
 if(i)await page.getByRole('button',{name:'新增路段',exact:true}).click();
 const leg=page.getByRole('group',{name:`路段 ${i+1}`,exact:true});
 await leg.getByLabel('路段方式',{exact:true}).selectOption(modes[i]);
 await leg.getByLabel('路段分鐘',{exact:true}).fill(String(minutes[i]));
 await leg.getByLabel('路段起站',{exact:true}).fill(['旅館','서울역','換線','合成轉乘站','出口'][i]);
 await leg.getByLabel('路段迄站',{exact:true}).fill(['서울역','合成轉乘站','月台','부산역','集合點'][i]);
 }
 // Click alternatives to dragging update the same ordered list.
 await page.getByRole('button',{name:'上移路段 5',exact:true}).click();
 await expect(page.getByRole('group',{name:'路段 4',exact:true}).getByLabel('路段方式',{exact:true})).toHaveValue('wait');
 await page.getByRole('button',{name:'下移路段 4',exact:true}).click();
 await expect(page.locator('.modal-overlay').getByRole('status')).toContainText('總時間 70 分鐘 · 1 次轉乘');
 await page.getByRole('button',{name:'儲存交通',exact:true}).click();
 await expect(page.locator('.modal-overlay')).toHaveCount(0);
 await inspectTransport(page);
 await page.reload();await inspectTransport(page);
 await relogin();await page.goto(`/trip/${trip}/wallet`);await inspectTransport(page);
 // Editing persisted routes reloads their order, rather than creating a second route.
 await page.getByRole('button',{name:'編輯交通',exact:true}).last().click();
 await expect(page.getByRole('group',{name:'路段 2',exact:true}).getByLabel('路段方式',{exact:true})).toHaveValue('train');
 await page.getByRole('button',{name:'取消',exact:true}).click();
 await page.goto(`/trip/${trip}`);await expect(stop).toContainText('交通未定');await expect(stop).not.toContainText('機車');
}
export async function inspectTransport(page:Page){
 await expect(page.getByRole('heading',{name:/捷運／地鐵/})).toBeVisible();
 const route=page.getByLabel('交通路線明細',{exact:true});
 await expect(route.locator('summary')).toHaveText('總時間 70 分鐘 · 1 次轉乘');
 if(!await route.evaluate(el=>(el as HTMLDetailsElement).open))await route.locator('summary').click();
 await expect(route.locator('li')).toHaveCount(5);
 await expect(route.locator('li')).toHaveText([/1\. 步行 · 5 分鐘/,/2\. 列車 · 25 分鐘/,/3\. 轉乘 · 7 分鐘/,/4\. 列車 · 30 分鐘/,/5\. 等候 · 3 分鐘/]);
 await expect(route).not.toContainText('機車');await expect(route).toContainText('尚未查證');
 const sum=await route.locator('li').evaluateAll(items=>items.reduce((total,item)=>total+Number(item.textContent?.match(/· (\d+) 分鐘/)?.[1]),0));expect(sum).toBe(70);
}
