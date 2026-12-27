import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { candidateFixture as rawCandidateFixture, clearPreviews, dataSnapshot, reply } from '../../scripts/import/real-fixture.mjs';
import { strictPerfLabel } from '../../scripts/local/perf-results.mjs';
import type { LocalFixture } from './support';
const candidateFixture = (s: Parameters<typeof rawCandidateFixture>[0], size: number) => rawCandidateFixture(s, size) as unknown as Promise<LocalFixture>;
import { perfTarget } from '../../scripts/local/perf-sql.mjs';
import { measureAction, matchesAction, browserPerfPlan, invalidSmallAssertions, type Timing, type TimingMeta } from './perf-measurement';
import { signIn, preventExternalTraffic } from './support';
import { defineProductionTests } from './p-perf-production';
if (['production', 'development-diagnostic'].includes(process.env.PERF_MODE ?? '')) defineProductionTests();
else {
const label=process.env.PERF_LABEL;
const device=process.env.LOCAL_PERF_DEVICE ?? 'desktop-chromium';
if(!label || !['original','optimized','restored','reapplied'].includes(label)) throw new Error('LOCAL_PERF_LABEL');
const rows:Timing[]=[];
const {sizes,runs}=browserPerfPlan(process.env);
function save() {
 mkdirSync('test-results/p4a1',{recursive:true});
 const columns=['size','sample','run','warm','step','outcome','real_pg_ms','pglite_ms','error_code','error_message'] as const;
 writeFileSync(`test-results/p4a1/browser-${label}-${device}.csv`,columns.join(',')+'\n'+rows.map(r=>columns.map(c=>'"'+String(r[c]??'').replaceAll('"','""')+'"').join(',')).join('\n')+'\n');
 const summaries=[...new Set(rows.map(r=>`${r.size}/${r.sample}/${r.step}/${r.warm}`))].map(key=>{
  const group=rows.filter(r=>`${r.size}/${r.sample}/${r.step}/${r.warm}`===key),ms=group.filter(r=>r.outcome==='success').map(r=>r.real_pg_ms!).sort((a,b)=>a-b);
  return {key,success:ms.length,timeout:group.filter(r=>r.outcome==='timeout').length,failure:group.filter(r=>r.outcome==='failure').length,
   median_ms:ms.length?(ms[Math.floor((ms.length-1)/2)]+ms[Math.ceil((ms.length-1)/2)])/2:null,max_ms:ms.at(-1)??null};
 });
 writeFileSync(`test-results/p4a1/browser-${label}-${device}.summary.json`,JSON.stringify({engine:'real PostgreSQL 17 via Next server actions',sizes,runs,invalid_small_assertions:invalidSmallAssertions(rows).length,summaries},null,2)+'\n');
}
const measured=(page:Page,meta:TimingMeta,step:string,action:()=>Promise<void>,validate?:()=>void|Promise<void>,prefix:unknown[]=[reply(),false])=>measureAction(page,meta,step,action,rows,save,validate,req=>matchesAction(req,new URL(page.url()).pathname.split('/')[2],prefix),{kind:step==='confirm'?'receipt':'preview',count:step==='confirm'?3:meta.sample==='built-in-10'?10:11});
test.afterAll(()=>{
 expect(invalidSmallAssertions(rows),'5／15 筆的斷言失敗代表量測無效；請查 CSV error_message').toEqual([]);
 if(strictPerfLabel(label)) expect(rows.filter(r=>r.outcome!=='success'),'修正版每輪預覽與確認都須成功').toEqual([]);
});
for(const size of sizes) test(`p ${size}: ${runs} run(s) 11-candidate preview and confirm`,async({page})=>{
 test.setTimeout(720_000);
 const s=perfTarget();await preventExternalTraffic(page);
 // Same untouched read trip across runs; independent equivalent write copies.
 const read=await candidateFixture(s,size),baseline=dataSnapshot(s,read.trip);
 try {
 await signIn(page,read.owner);
 for(let run=0;run<runs;run++) {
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
  },async()=>{
   expect(dataSnapshot(s,write.trip).candidates).toHaveLength(size);
   await expect(page.locator('.import-item input:checked')).toHaveCount(0);
   for(let n=1;n<=3;n++) await page.getByLabel(`選取 candidate-${n}`,{exact:true}).check();
   await expect(page.locator('.import-item input:checked')).toHaveCount(3);
   await page.getByRole('button',{name:'確認所選項目',exact:true}).click();
  });
  if(!prepared) continue;
  const confirmed=await measured(page,meta,'confirm',async()=>{
   await page.getByRole('dialog').getByRole('button',{name:'套用至 本機合成資料庫',exact:true}).click();
   await expect(page.getByRole('heading',{name:'匯入收據',exact:true})).toBeVisible();
   await expect(page.locator('.import-receipt')).toContainText('新增 3 筆');
  },async()=>{
   expect(dataSnapshot(s,write.trip).candidates).toHaveLength(size+3);
   await page.reload();await page.getByRole('button',{name:'查看收據',exact:true}).click();await expect(page.locator('.import-receipt')).toContainText('新增 3 筆');
   expect(dataSnapshot(s,write.trip).candidates).toHaveLength(size+3);
  },[['candidate-1','candidate-2','candidate-3']]);
  if(!confirmed) continue;
  if(run===0)await page.screenshot({path:join('test-results/p4a1',`${label}-${device}-${size}-receipt.png`),fullPage:true,animations:'disabled'});
  } finally {await write.cleanup();await signIn(page,read.owner);}
 }
 } finally {await read.cleanup();}
});
test(`p built-in 10-item sample: ${runs} run(s) previews`,async({page})=>{
 test.setTimeout(360_000);const s=perfTarget(),f=await candidateFixture(s,0);await preventExternalTraffic(page);await signIn(page,f.owner);
 const before=dataSnapshot(s,f.trip);
 try {
 for(let run=0;run<runs;run++) {
  await page.goto(`/trip/${f.trip}/import`);await page.getByRole('button',{name:'從 AI 對話加入',exact:true}).click();await page.getByRole('button',{name:'載入合成範例',exact:true}).click();
  const sampleReply=await page.getByLabel('貼上 AI 回覆').inputValue();
  await measured(page,{size:0,sample:'built-in-10',run,warm:run>0},'preview',async()=>{
   await page.getByRole('button',{name:'預覽候選',exact:true}).click();await expect(page.locator('.import-item')).toHaveCount(10);
   await expect(page.getByLabel('選取 candidate-9',{exact:true})).toBeDisabled();
  },()=>expect(dataSnapshot(s,f.trip)).toEqual(before),[sampleReply,false]);
  clearPreviews(s,f.trip,f.owner);
 }
 } finally {await f.cleanup();}
});

}
