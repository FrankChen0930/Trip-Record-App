import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { test, expect, id } from './mock';
import { aiSample } from '../../lib/import/ai-sample';
import { candidatePrompt } from '../../lib/import/ai-format';
import type { Page } from '@playwright/test';
const path=`/trip/${id(41)}/import`;
test.beforeEach(async({mock})=>{
  const current=mock.tables.trips.find(trip=>trip.id===id(41))!;
  mock.tables.group_members.push({id:id(999),group_id:current.group_id,member_id:id(21),role:'member'});
});
async function enter(page:Page) {
  await page.goto(path);
  await page.getByRole('button',{name:'從 AI 對話加入',exact:true}).click();
}
async function preview(page:Page) {
  await page.getByRole('button',{name:'預覽候選',exact:true}).click();
  await expect(page.getByRole('heading',{name:'匯入預覽',exact:true})).toBeVisible();
}
async function confirm(page:Page) {
  await page.getByRole('button',{name:'確認所選項目',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'套用至 MOCK',exact:true}).click();
  await expect(page.getByRole('heading',{name:'匯入收據',exact:true})).toBeVisible();
}
async function shot(page:Page,name:string) {
  mkdirSync('test-results/phase4a',{recursive:true});
  await page.screenshot({path:`test-results/phase4a/${name}-${test.info().project.name}.png`,fullPage:true,scale:'css'});
}
test('A01 A02 A07 A08: prompt, ten candidates, bare/fenced reply, preview has no writes, only three applied, history and undo',async({page,mock})=>{
  await page.setViewportSize({width:test.info().project.name==='desktop-chromium'?1440:390,height:900});
  await enter(page);
  const prompt=await page.getByLabel('提示詞全文').inputValue();expect(prompt).toBe(candidatePrompt());
  mkdirSync('test-results/phase4a',{recursive:true});writeFileSync('test-results/phase4a/PROMPT.txt',prompt);writeFileSync('test-results/phase4a/SAMPLE.json',JSON.stringify(aiSample,null,2));
  // Clipboard rejection exposes a selectable fallback with the exact text.
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>Promise.reject(new Error('synthetic denied'))},configurable:true}));
  await page.getByRole('button',{name:'複製提示詞',exact:true}).click();
  await expect(page.getByLabel('手動複製文字')).toHaveValue(prompt);
  await page.getByRole('button',{name:'載入合成範例',exact:true}).click();
  const raw=await page.getByLabel('貼上 AI 回覆').inputValue();
  await page.getByLabel('貼上 AI 回覆').fill(`\`\`\`json\n${raw}\n\`\`\``);
  await preview(page);
  expect(mock.writes).toEqual([]);await expect(page.locator('.import-item')).toHaveCount(10);
  await expect(page.getByLabel('選取 candidate-9',{exact:true})).toBeDisabled();
  await expect(page.locator('.import-item-badges').getByText('待查',{exact:true})).toHaveCount(10);
  await expect(page.getByText('來源說法待核對',{exact:true})).toBeVisible();
  await expect(page.getByTestId('ai-source-review')).toContainText('合成來源分歧館');
  await expect(page.getByText('預估 KRW 0',{exact:true})).toBeVisible();
  await expect(page.getByText('費用待查',{exact:true}).first()).toBeVisible();
  await shot(page,'preview');
  for(const ref of [4,5,6,7,8,10]) await page.getByLabel(`選取 candidate-${ref}`,{exact:true}).uncheck();
  await confirm(page);
  await expect(page.locator('.import-receipt')).toContainText('MOCK 新增 3 筆');
  await expect(page.getByRole('link',{name:'看這批候選',exact:true})).toHaveAttribute('href',`/trip/${id(41)}/plan`);
  const receipt = page.locator('.import-receipt');
  await expect(receipt).toContainText('MOCK 新增 3 筆、更新 0 筆、未匯入 6 筆');
  await expect(receipt.getByRole('heading', { name: '未勾選 6 筆（未匯入，可重新預覽再加入）', exact: true })).toBeVisible();
  for (const name of ['合成韓屋展館', '合成書店', '合成公園', '合成夜景', '合成茶屋', '合成來源分歧館']) {
    await expect(receipt.getByText(`${name}：未勾選，未匯入`, { exact: true })).toBeVisible();
  }
  await expect(receipt).not.toContainText('確認後才會匯入');
  await expect(receipt).not.toContainText('待處理 6 筆');
  await shot(page,'receipt');
  await page.getByRole('button', { name: '重新預覽未匯入項目', exact: true }).click();
  await expect(page.locator('.import-item')).toHaveCount(10);
  for (const ref of [4, 5, 6, 7, 8, 10]) await expect(page.getByLabel(`選取 candidate-${ref}`, { exact: true })).toBeChecked();
  for (const ref of [1, 2, 3, 9]) await expect(page.getByLabel(`選取 candidate-${ref}`, { exact: true })).toBeDisabled();

  // Same unedited draft keeps its request id after returning to the input.
  await page.getByRole('button',{name:'重新選擇',exact:true}).click();
  await expect(page.getByLabel('貼上 AI 回覆')).toHaveValue(`\`\`\`json\n${raw}\n\`\`\``);
  await preview(page);
  for(const ref of [1,2,3,9]) await expect(page.getByLabel(`選取 candidate-${ref}`,{exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'重新選擇',exact:true}).click();
  await page.getByLabel('貼上 AI 回覆').fill('{"candidates":[{"name":"合成新草稿不得混入舊收據"}]}');await preview(page);
  await page.getByRole('button',{name:'查看收據',exact:true}).click();await expect(page.locator('.import-receipt')).toContainText('MOCK 新增 3 筆');
  await expect(page.locator('.import-receipt')).not.toContainText('合成新草稿不得混入舊收據');
  await expect(page.getByRole('button',{name:'重新預覽未匯入項目',exact:true})).toHaveCount(0);
  await page.reload();await page.getByRole('button',{name:'查看收據',exact:true}).click();
  await expect(page.locator('.import-receipt')).toContainText('MOCK 新增 3 筆');
  await expect(receipt).toContainText('未勾選 6 筆（未匯入，可重新預覽再加入）');
  await expect(receipt.getByText(/：未勾選，未匯入$/, { exact: false })).toHaveCount(6);
  await expect(receipt).not.toContainText('確認後才會匯入');
  await page.getByRole('button',{name:'撤銷批次',exact:true}).click();await expect(page.getByText(/撤銷完成：3 筆/)).toBeVisible();
  await page.getByRole('button',{name:'撤銷批次',exact:true}).click();await expect(page.getByText(/已撤銷 3 筆/)).toBeVisible();
  expect(mock.writes).toEqual([]);
});
test('A06 A07: invalid/foreign fields, multiple blocks and oversize keep phone input, correction works',async({page})=>{
  await enter(page);const input=page.getByLabel('貼上 AI 回覆');
  for(const invalid of ['{"candidates":[{"name":"合成","user_id":"foreign"}]}','```json\n{}\n```\n```json\n{}\n```','{"candidates":[{"name":"合成"}],"target":{"id":"foreign"}}']) {
    await input.fill(invalid);await page.getByRole('button',{name:'預覽候選',exact:true}).click();
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible();await expect(input).toHaveValue(invalid);await expect(page.getByRole('heading',{name:'匯入預覽',exact:true})).toHaveCount(0);
  }
  // Set via browser input to avoid typing a megabyte through the automation protocol.
  await input.fill(' '.repeat(1048576)+'{}');await page.getByRole('button',{name:'預覽候選',exact:true}).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('1 MB');await expect(input).toHaveValue(' '.repeat(1048576)+'{}');
  await input.fill(JSON.stringify(aiSample));await preview(page);
});
test('A03: two pages confirm the same batch concurrently, history recovers reply; changed content under same id refuses',async({page,context})=>{
  // Full JSON entry expresses the same app-owned draft in two pages without inventing another batch.
  const request={schema_version:'1.0',request_id:`synthetic-concurrent-${test.info().project.name}`,mode:'preview',target:{type:'trip',id:id(41)},items:[{client_ref:'a',kind:'candidate',payload:{name_zh:'合成並行候選'},sources:[],depends_on:[]}]};
  const second=await context.newPage();
  const load=async(p:Page,value:unknown)=>{
    await p.goto(path);await p.getByText('進階：貼上 JSON',{exact:true}).click();await p.getByLabel('貼上 JSON').fill(JSON.stringify(value));await p.getByRole('button',{name:'驗證並預覽',exact:true}).click();await expect(p.getByRole('heading',{name:'匯入預覽',exact:true})).toBeVisible();
  };
  await load(page,request);await load(second,request);
  await page.getByRole('button',{name:'確認所選項目',exact:true}).click();await second.getByRole('button',{name:'確認所選項目',exact:true}).click();
  await shot(page,'two-pages-confirming-first');await shot(second,'two-pages-confirming-second');
  await Promise.all([page.getByRole('dialog').getByRole('button',{name:'套用至 MOCK',exact:true}).click(),second.getByRole('dialog').getByRole('button',{name:'套用至 MOCK',exact:true}).click()]);
  for(const p of [page,second]) await expect(p.locator('.import-receipt')).toContainText('MOCK 新增 1 筆');
  await page.reload();await expect(page.locator('.import-history-card')).toHaveCount(1);await page.getByRole('button',{name:'查看收據',exact:true}).click();await expect(page.locator('.import-receipt')).toContainText('MOCK 新增 1 筆');
  const changed=structuredClone(request);changed.items[0].payload.name_zh='合成不同內容';await page.goto(path);await page.getByText('進階：貼上 JSON',{exact:true}).click();await page.getByLabel('貼上 JSON').fill(JSON.stringify(changed));await page.getByRole('button',{name:'驗證並預覽',exact:true}).click();await expect(page.getByRole('main').getByRole('alert')).toContainText('同一批次已有不同內容');await expect(page.getByRole('heading',{name:'匯入預覽',exact:true})).toHaveCount(0);
  await second.close();
});
test('A02 A03 A06: missing dependency, stale version and foreign full JSON targets refuse without writes',async({page,context})=>{
  const request={schema_version:'1.0',request_id:'synthetic-deps',mode:'preview',target:{type:'trip',id:id(41)},items:[{client_ref:'a',kind:'candidate',payload:{name_zh:'合成依賴甲'},sources:[],depends_on:[]},{client_ref:'b',kind:'candidate',payload:{name_zh:'合成依賴乙'},sources:[],depends_on:['a']}]};
  await page.goto(path);await page.getByText('進階：貼上 JSON',{exact:true}).click();await page.getByLabel('貼上 JSON').fill(JSON.stringify({...request,target:{type:'trip',id:id(42)}}));await page.getByRole('button',{name:'驗證並預覽',exact:true}).click();await expect(page.getByRole('main').getByRole('alert')).toContainText('目標與目前旅程不同');
  await page.getByLabel('貼上 JSON').fill(JSON.stringify(request));await page.getByRole('button',{name:'驗證並預覽',exact:true}).click();await expect(page.getByLabel('選取 a',{exact:true})).toBeVisible();await page.getByLabel('選取 a',{exact:true}).uncheck();await page.getByRole('button',{name:'確認所選項目',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'套用至 MOCK',exact:true}).click();await expect(page.getByRole('main').getByRole('alert')).toContainText('請勾選需要的相依項目');await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByRole('button',{name:'確認所選項目',exact:true})).toBeFocused();await expect(page.getByLabel('選取 a',{exact:true})).not.toBeChecked();
  await page.keyboard.press('Escape');
  const other=await context.newPage();await other.goto(path);await other.getByRole('button',{name:'從 AI 對話加入',exact:true}).click();await other.getByLabel('貼上 AI 回覆').fill('{"candidates":[{"name":"合成改變版本"}]}');await preview(other);await confirm(other);
  await page.getByLabel('選取 a',{exact:true}).check();await page.getByRole('button',{name:'確認所選項目',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'套用至 MOCK',exact:true}).click();await expect(page.getByRole('main').getByRole('alert')).toContainText('資料已變更');await expect(page.getByRole('dialog')).toHaveCount(0);await other.close();
});
test('360/430 panels and text fit all themes, input changes require a fresh preview',async({page})=>{
  await enter(page);
  for(const width of [360,430]) for(const theme of ['sky','postcard','aurora']) {
    await page.setViewportSize({width,height:900});await page.evaluate(theme=>document.documentElement.setAttribute('data-app-theme',theme),theme);
    await expect(page.getByRole('button',{name:'預覽候選',exact:true})).toBeDisabled();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    for(const name of ['複製提示詞','選取全文','載入合成範例','複製修正提示']) { const box=await page.getByRole('button',{name,exact:true}).boundingBox();expect(box!.height).toBeGreaterThanOrEqual(44); }
    await shot(page,`input-${width}-${theme}`);
  }
  await page.getByRole('button',{name:'載入合成範例',exact:true}).click();await preview(page);await page.getByRole('button',{name:'確認所選項目',exact:true}).click();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByRole('button',{name:'確認所選項目',exact:true})).toBeFocused();
  await page.getByRole('button',{name:'確認所選項目',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByRole('button',{name:'確認所選項目',exact:true})).toBeFocused();await expect(page).toHaveURL(new RegExp(`${path}$`));
  await page.getByRole('button',{name:'重新選擇',exact:true}).click();await page.getByLabel('貼上 AI 回覆').fill('{"candidates":[{"name":"合成新版本"}]}');await expect(page.getByRole('button',{name:'確認所選項目',exact:true})).toHaveCount(0);await preview(page);await expect(page.locator('.import-item')).toHaveCount(1);
});

test('A08: first agent reply from synthetic dialogue is accepted without repair',async({page})=>{
  const raw=readFileSync('docs/ai-import/PHASE4A_AGENT_REPLY.json','utf8');
  await enter(page);expect(await page.getByLabel('提示詞全文').inputValue()).toBe(candidatePrompt());
  await page.getByLabel('貼上 AI 回覆').fill(raw);await preview(page);
  await expect(page.locator('.import-item')).toHaveCount(10);await expect(page.getByLabel('選取 candidate-9',{exact:true})).toBeDisabled();
  mkdirSync('test-results/phase4a',{recursive:true});writeFileSync('test-results/phase4a/AGENT_FIRST_REPLY.json',raw);
  await shot(page,'agent-first-reply');
});

test('A06: account and trip changes clear draft and preview; refresh never resends input',async({page,mock})=>{
  await enter(page);await page.getByRole('button',{name:'載入合成範例',exact:true}).click();await preview(page);
  await mock.changeSession(22,'TOKEN_REFRESHED');await expect(page.getByRole('heading',{name:'匯入預覽',exact:true})).toBeVisible();
  await mock.changeSession(21);await expect(page.getByRole('heading',{name:'匯入預覽',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'從 AI 對話加入',exact:true}).click();await expect(page.getByLabel('貼上 AI 回覆')).toHaveValue('');
  await page.getByLabel('貼上 AI 回覆').fill('{"candidates":[{"name":"合成未送出"}]}');
  await page.goto(`/trip/${id(40)}/import`);await page.getByRole('button',{name:'從 AI 對話加入',exact:true}).click();await expect(page.getByLabel('貼上 AI 回覆')).toHaveValue('');
  await page.reload();await page.getByRole('button',{name:'從 AI 對話加入',exact:true}).click();await expect(page.getByLabel('貼上 AI 回覆')).toHaveValue('');await expect(page.locator('.import-item')).toHaveCount(0);
});

test('A03: double clicks insert once; a lost action reply is recovered from history without resend',async({page})=>{
  await enter(page);await page.getByLabel('貼上 AI 回覆').fill('{"candidates":[{"name":"合成雙擊候選"}]}');
  await page.getByRole('button',{name:'預覽候選',exact:true}).dblclick();await expect(page.getByRole('heading',{name:'匯入預覽',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'確認所選項目',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'套用至 MOCK',exact:true}).dblclick();
  await expect(page.locator('.import-receipt')).toContainText('MOCK 新增 1 筆');await expect(page.locator('.import-history-card')).toHaveCount(1);
  await page.getByRole('button',{name:'重新選擇',exact:true}).click();await page.getByLabel('貼上 AI 回覆').fill('{"candidates":[{"name":"合成遺失回覆候選"}]}');await preview(page);await page.getByRole('button',{name:'確認所選項目',exact:true}).click();
  let lost=false;
  await page.route('**/trip/*/import',async route=>{
    if(!lost && route.request().method()==='POST') {lost=true;await route.fetch();await route.abort('failed');}
    else await route.fallback();
  });
  await page.getByRole('dialog').getByRole('button',{name:'套用至 MOCK',exact:true}).click();
  await expect.poll(()=>lost).toBe(true);await expect(page.getByRole('main').getByRole('alert')).toContainText('未收到操作結果');await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();await expect(page.locator('.import-history-card')).toHaveCount(2);
  await page.getByRole('button',{name:'查看收據',exact:true}).first().click();await expect(page.locator('.import-receipt')).toContainText('MOCK 新增 1 筆');
});

test('A07: existing JSON file entry preserves receipt, duplicate reason and undo',async({page})=>{
  const item={client_ref:'file-a',kind:'candidate',payload:{name_zh:'合成選檔候選'},sources:[],depends_on:[]};
  const request={schema_version:'1.0',request_id:'synthetic-file-batch',mode:'preview',target:{type:'trip',id:id(41)},items:[item,{...item,client_ref:'file-duplicate'}]};
  await page.goto(path);await page.locator('input[type=file]').setInputFiles({name:'synthetic-candidates.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(request))});
  await page.getByRole('button',{name:'驗證並預覽',exact:true}).click();await expect(page.getByLabel('選取 file-duplicate',{exact:true})).toBeDisabled();await confirm(page);
  await expect(page.locator('.import-receipt')).toContainText('MOCK 新增 1 筆');await expect(page.locator('.import-receipt')).toContainText('重複略過 1 筆');
  await page.getByRole('button',{name:'撤銷批次',exact:true}).click();await expect(page.getByText(/撤銷完成：1 筆/)).toBeVisible();
});
