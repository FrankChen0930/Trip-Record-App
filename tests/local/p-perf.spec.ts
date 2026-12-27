import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { candidateFixture, clearPreviews, dataSnapshot, reply, sizes } from '../../scripts/import/real-fixture.mjs';
import { strictPerfLabel } from '../../scripts/local/perf-results.mjs';
import { perfTarget } from '../../scripts/local/perf-sql.mjs';
import { measureAction, type Timing } from './perf-measurement';
import { signIn, preventExternalTraffic } from './support';
const label=process.env.PERF_LABEL;
const device=process.env.LOCAL_PERF_DEVICE ?? 'desktop-chromium';
if(!label || !['original','optimized','restored','reapplied'].includes(label)) throw new Error('LOCAL_PERF_LABEL');
const rows:Timing[]=[];
function save() {
 mkdirSync('test-results/p4a1',{recursive:true});
 const columns=['size','sample','run','warm','step','outcome','real_pg_ms','pglite_ms','error_code'] as const;
 writeFileSync(`test-results/p4a1/browser-${label}-${device}.csv`,columns.join(',')+'\n'+rows.map(r=>columns.map(c=>'"'+String(r[c]??'').replaceAll('"','""')+'"').join(',')).join('\n')+'\n');
 const summaries=[...new Set(rows.map(r=>`${r.size}/${r.sample}/${r.step}/${r.warm}`))].map(key=>{
  const group=rows.filter(r=>`${r.size}/${r.sample}/${r.step}/${r.warm}`===key),ms=group.filter(r=>r.outcome==='success').map(r=>r.real_pg_ms!).sort((a,b)=>a-b);
  return {key,success:ms.length,timeout:group.filter(r=>r.outcome==='timeout').length,failure:group.filter(r=>r.outcome==='failure').length,
   median_ms:ms.length?(ms[Math.floor((ms.length-1)/2)]+ms[Math.ceil((ms.length-1)/2)])/2:null,max_ms:ms.at(-1)??null};
 });
 writeFileSync(`test-results/p4a1/browser-${label}-${device}.summary.json`,JSON.stringify({engine:'real PostgreSQL 17 via Next server actions',summaries},null,2)+'\n');
}
const measured=(page:Page,meta:Omit<Timing,'step'|'outcome'|'real_pg_ms'|'pglite_ms'|'error_code'>,step:string,action:()=>Promise<void>,validate?:()=>void|Promise<void>)=>measureAction(page,meta,step,action,rows,save,validate);
test.afterAll(()=>{
 if(strictPerfLabel(label)) expect(rows.filter(r=>r.outcome!=='success'),'修正版每輪預覽與確認都須成功').toEqual([]);
});
for(const size of sizes) test(`p ${size}: first + five warm 11-candidate preview and confirm`,async({page})=>{
 test.setTimeout(720_000);
 const s=perfTarget();await preventExternalTraffic(page);
 // Same untouched read trip for six previews; six independent equivalent write copies.
 const read=await candidateFixture(s,size),baseline=dataSnapshot(s,read.trip);
 try {
 await signIn(page,read.owner);
 for(let run=0;run<6;run++) {
  const meta={size,sample:'A08-11',run,warm:run>0};
  await page.goto(`/trip/${read.trip}/import`);await page.getByRole('button',{name:'從 AI 對話加入',exact:true}).click();await page.getByLabel('貼上 AI 回覆').fill(reply());
  const previewOK=await measured(page,meta,'preview',async()=>{
   await page.getByRole('button',{name:'預覽候選',exact:true}).click();
   await expect(page.getByRole('heading',{name:'匯入預覽',exact:true})).toBeVisible();
   await expect(page.locator('.import-item')).toHaveCount(11);
   await expect(page.getByLabel('選取 candidate-1',{exact:true})).toBeEnabled();
  },()=>expect(dataSnapshot(s,read.trip)).toEqual(baseline));
  clearPreviews(s,read.trip,read.owner);
  if(previewOK&&run===0)await page.screenshot({path:join('test-results/p4a1',`${label}-${device}-${size}-preview.png`),fullPage:true,animations:'disabled'});
  const write=await candidateFixture(s,size);
  try {
  await signIn(page,write.owner);
  await page.goto(`/trip/${write.trip}/import`);await page.getByRole('button',{name:'從 AI 對話加入',exact:true}).click();await page.getByLabel('貼上 AI 回覆').fill(reply());
  const prepared=await measured(page,meta,'confirm_preview',async()=>{
   await page.getByRole('button',{name:'預覽候選',exact:true}).click();
   await expect(page.getByRole('heading',{name:'匯入預覽',exact:true})).toBeVisible();
   await expect(page.locator('.import-item')).toHaveCount(11);
   await expect(page.getByLabel('選取 candidate-1',{exact:true})).toBeEnabled();
  },()=>expect(dataSnapshot(s,write.trip).candidates).toHaveLength(size));
  if(!prepared) continue;
  for(let n=1;n<=11;n++) {
   const box=page.getByLabel(`選取 candidate-${n}`,{exact:true});if(n<=3)await box.check();else await box.uncheck();
  }
  await page.getByRole('button',{name:'確認所選項目',exact:true}).click();
  const confirmed=await measured(page,meta,'confirm',async()=>{
   await page.getByRole('dialog').getByRole('button',{name:'套用至 本機合成資料庫',exact:true}).click();
   await expect(page.getByRole('heading',{name:'匯入收據',exact:true})).toBeVisible();
   await expect(page.locator('.import-receipt')).toContainText('新增 3 筆');
  },async()=>{
   expect(dataSnapshot(s,write.trip).candidates).toHaveLength(size+3);
   await page.reload();await page.getByRole('button',{name:'查看收據',exact:true}).click();await expect(page.locator('.import-receipt')).toContainText('新增 3 筆');
   expect(dataSnapshot(s,write.trip).candidates).toHaveLength(size+3);
  });
  if(!confirmed) continue;
  if(run===0)await page.screenshot({path:join('test-results/p4a1',`${label}-${device}-${size}-receipt.png`),fullPage:true,animations:'disabled'});
  } finally {await write.cleanup();await signIn(page,read.owner);}
 }
 } finally {await read.cleanup();}
});
test('p built-in 10-item sample: first + five warm previews',async({page})=>{
 test.setTimeout(360_000);const s=perfTarget(),f=await candidateFixture(s,0);await preventExternalTraffic(page);await signIn(page,f.owner);
 const before=dataSnapshot(s,f.trip);
 try {
 for(let run=0;run<6;run++) {
  await page.goto(`/trip/${f.trip}/import`);await page.getByRole('button',{name:'從 AI 對話加入',exact:true}).click();await page.getByRole('button',{name:'載入合成範例',exact:true}).click();
  await measured(page,{size:0,sample:'built-in-10',run,warm:run>0},'preview',async()=>{
   await page.getByRole('button',{name:'預覽候選',exact:true}).click();await expect(page.locator('.import-item')).toHaveCount(10);
   await expect(page.getByLabel('選取 candidate-9',{exact:true})).toBeDisabled();
  },()=>expect(dataSnapshot(s,f.trip)).toEqual(before));
  clearPreviews(s,f.trip,f.owner);
 }
 } finally {await f.cleanup();}
});
