import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { makeFixture, signIn, logout, shot, localStatus, preventExternalTraffic } from './support';
import { sql, request as http } from '../../scripts/local/common.mjs';
import { literal as q, rpc } from '../../scripts/local/verify-support.mjs';
import { adaptCandidateReply } from '../../lib/import/ai-candidates';
import { aiSample } from '../../lib/import/ai-sample';
import { ImportService, type Preview, type Receipt } from '../../lib/import/service';
import type { ImportRequest, ImportTarget } from '../../lib/domain/import-contract';
import { showCandidates, openPlanManagement } from '../helpers/plan-controls';
import type { Actor, LocalFixture } from './support';
const count = (f:LocalFixture,table:string) => Number(sql(localStatus().DB_URL,`select count(*) from ${table} where trip_id=${q(f.trip)};`,{readonly:true}).trim());
async function simple(page:Page,trip:string,text=JSON.stringify(aiSample)) {
  await page.goto(`/trip/${trip}/import`);await page.getByRole('button',{name:'從 AI 對話加入',exact:true}).click();
  await page.getByLabel('貼上 AI 回覆').fill(text);await page.getByRole('button',{name:'預覽候選',exact:true}).click();
  await expect(page.getByRole('heading',{name:'匯入預覽',exact:true})).toBeVisible();
}
async function full(page:Page,trip:string,request:unknown) {
  await page.goto(`/trip/${trip}/import`);await page.getByText('進階：貼上 JSON',{exact:true}).click();
  await page.getByLabel('貼上 JSON').fill(JSON.stringify(request));await page.getByRole('button',{name:'驗證並預覽',exact:true}).click();
  await expect(page.getByRole('heading',{name:'匯入預覽',exact:true})).toBeVisible();
}
async function confirm(page:Page) {
  await page.getByRole('button',{name:'確認所選項目',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'套用至 本機合成資料庫',exact:true}).click();
  await expect(page.getByRole('heading',{name:'匯入收據',exact:true})).toBeVisible();
}
// Playwright's CJS loader cannot load the .mjs env gate in supabase.ts.
// Exercise the same real user-JWT RPCs through a test-only transport.
async function importRpc<T = unknown>(client: {rpc:(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:{message:string}|null}>}, name:string,args:Record<string,unknown>):Promise<T> {
  const result=await client.rpc(name,args);if(result.error) throw new Error(result.error.message);return result.data as T;
}
function serviceFor(f:LocalFixture,who:Actor) {
  const s=localStatus(),client={rpc:async(name:string,args:Record<string,unknown>)=>{
    const response=await rpc(s,who,name,args);const data=response.status===204?null:await response.json();return {data:response.ok?data:null,error:response.ok?null:{message:data?.message??'LOCAL_AI_RPC'}};
  }};
  const history=()=>importRpc<Receipt[]>(client,'app_import_history',{p_trip:f.trip});
  const repository={read:()=>importRpc<Preview['snapshot']>(client,'app_import_read',{p_trip:f.trip}),
    find:async(_actor:unknown,request:ImportRequest)=>(await history()).find(r=>r.requestId===request.request_id),
    apply:(input:unknown)=>importRpc<Receipt>(client,'app_import_apply',{p_trip:f.trip,p_input:input}),history,
    batch:async(_actor:unknown,_target:ImportTarget,batch:string)=>(await history()).find(r=>r.batchId===batch),
    undo:(_actor:unknown,batch:string)=>importRpc<import('../../lib/domain/import-contract').UndoPlan>(client,'app_import_undo',{p_trip:f.trip,p_batch:batch})};
  const authorizer={authorize:()=>importRpc<import('../../lib/domain/import-contract').ImportPermission>(client,'app_import_access',{p_trip:f.trip})};
  return {client,actor:{id:who.member},service:new ImportService(repository,authorizer,{now:()=>new Date().toISOString()},{next:randomUUID})};
}
test('A01 A02 A06 A07: real adapter page, preview counts, selection, input and account boundaries',async({page})=>{
  test.setTimeout(240_000);const f=await makeFixture(),s=localStatus(),outsider=await f.actor('ai-outsider');
  // Keep the isolated synthetic fixture for coordinator inspection, like import/korea suites.
  sql(s.DB_URL,`update trips set base_currency='KRW' where id=${q(f.trip)};`);
  await preventExternalTraffic(page);await signIn(page,f.owner);
  await simple(page,f.trip,`\`\`\`json\n${JSON.stringify(aiSample)}\n\`\`\``);
  expect(count(f,'trip_bucket_list')).toBe(0);expect(count(f,'candidate_votes')).toBe(0);expect(count(f,'trip_itinerary')).toBe(0);
  await expect(page.locator('.import-item')).toHaveCount(10);await expect(page.getByLabel('選取 candidate-9',{exact:true})).toBeDisabled();await shot(page,'ai-A01-preview');
  await expect(page.getByText('已選 0／9',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'確認所選項目',exact:true})).toBeDisabled();
  for(const ref of [1,2,3]) await page.getByLabel(`選取 candidate-${ref}`,{exact:true}).check();
  await confirm(page);await expect.poll(()=>count(f,'trip_bucket_list')).toBe(3);expect(count(f,'candidate_votes')).toBe(0);expect(count(f,'trip_itinerary')).toBe(0);
  const receipt = page.locator('.import-receipt');
  await expect(receipt).toContainText('本機合成資料庫 新增 3 筆、更新 0 筆、未匯入 6 筆');
  await expect(receipt.getByRole('heading', {name:'未勾選 6 筆（未匯入，可重新預覽再加入）',exact:true})).toBeVisible();
  await expect(receipt.getByText(/：未勾選，未匯入$/)).toHaveCount(6);
  await expect(receipt).not.toContainText('確認後才會匯入');
  await page.getByRole('button', {name:'重新預覽未匯入項目',exact:true}).click();
  for (const ref of [4,5,6,7,8,10]) await expect(page.getByLabel(`選取 candidate-${ref}`,{exact:true})).not.toBeChecked();
  await expect(page.getByText('已選 0／6',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'確認所選項目',exact:true})).toBeDisabled();
  for (const ref of [1,2,3,9]) await expect(page.getByLabel(`選取 candidate-${ref}`,{exact:true})).toBeDisabled();
  await page.reload();await page.getByRole('button',{name:'查看收據',exact:true}).click();await expect(receipt).toContainText('新增 3 筆');
  for (const theme of ['sky','postcard','aurora']) {
    await page.evaluate(value=>document.documentElement.setAttribute('data-app-theme',value),theme);
    await expect(receipt).toContainText('未勾選 6 筆（未匯入，可重新預覽再加入）');
    await expect(receipt.getByText(/：未勾選，未匯入$/)).toHaveCount(6);
    await expect(receipt).not.toContainText('確認後才會匯入');
    await expect(receipt).not.toContainText('待處理 6 筆');
  }
  // Both direct RPC and the real page must reject unauthorised callers.
  const denied=await rpc(s,outsider,'app_import_read',{p_trip:f.trip});expect(denied.ok).toBe(false);
  const anon=await http(s.API_URL,'/rest/v1/rpc/app_import_read',s.ANON_KEY,{method:'POST',body:{p_trip:f.trip}});expect(anon.ok).toBe(false);
  await logout(page);await signIn(page,f.member);await page.goto(`/trip/${f.trip}/import`);
  await expect(page.locator('.import-history-card')).toHaveCount(0);await expect(page.getByRole('heading',{name:'匯入收據',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'從 AI 對話加入',exact:true}).click();await expect(page.getByLabel('貼上 AI 回覆')).toHaveValue('');
  await logout(page);await signIn(page,outsider);await page.goto(`/trip/${f.trip}/import`);
  await expect(page.getByRole('alert').filter({hasText:'無法存取旅程'})).toBeVisible();await expect(page.getByLabel('貼上 AI 回覆')).toHaveCount(0);await expect(page.getByRole('button',{name:'查看收據',exact:true})).toHaveCount(0);
  await logout(page);await signIn(page,f.owner);await page.goto(`/trip/${f.trip}/import`);await page.getByRole('button',{name:'從 AI 對話加入',exact:true}).click();await expect(page.getByLabel('貼上 AI 回覆')).toHaveValue('');
  const bad='{"candidates":[{"name":"合成拒絕","actor":"foreign"}]}';await page.getByLabel('貼上 AI 回覆').fill(bad);await page.getByRole('button',{name:'預覽候選',exact:true}).click();await expect(page.getByRole('main').getByRole('alert')).toContainText('不支援的欄位');await expect(page.getByLabel('貼上 AI 回覆')).toHaveValue(bad);
  for(const invalid of ['```json\n{}\n```\n```json\n{}\n```',' '.repeat(1048576)+'{}']) {
    await page.getByLabel('貼上 AI 回覆').fill(invalid);await page.getByRole('button',{name:'預覽候選',exact:true}).click();await expect(page.getByRole('main').getByRole('alert')).toBeVisible();await expect(page.getByLabel('貼上 AI 回覆')).toHaveValue(invalid);
  }
  // A foreign target remains rejected in the original full JSON path.
  await page.getByRole('button',{name:'選檔與進階 JSON',exact:true}).click();await page.getByText('進階：貼上 JSON',{exact:true}).click();
  const foreign=adaptCandidateReply(JSON.stringify(aiSample),randomUUID(),{requestId:randomUUID(),pastedOn:'2026-12-27'});await page.getByLabel('貼上 JSON').fill(JSON.stringify(foreign));await page.getByRole('button',{name:'驗證並預覽',exact:true}).click();await expect(page.getByRole('main').getByRole('alert')).toContainText('目標與目前旅程不同');
  expect(count(f,'trip_bucket_list')).toBe(3);
});
test('A03: two authenticated browser contexts race, replay/history, changed content and stale versions',async({browser})=>{
  test.setTimeout(240_000);const f=await makeFixture(),contexts=[await browser.newContext(),await browser.newContext()];
  const pages=await Promise.all(contexts.map(c=>c.newPage()));
  try {
    for(const page of pages) {await preventExternalTraffic(page);await signIn(page,f.owner);}
    const request=adaptCandidateReply('{"candidates":[{"name":"合成兩頁並行"}]}',f.trip,{requestId:randomUUID(),pastedOn:'2026-12-27'});
    for(const page of pages) {await full(page,f.trip,request);await page.getByRole('button',{name:'確認所選項目',exact:true}).click();}
    await shot(pages[0],'ai-A03-first-context');await shot(pages[1],'ai-A03-second-context');
    await Promise.all(pages.map(page=>page.getByRole('dialog').getByRole('button',{name:'套用至 本機合成資料庫',exact:true}).click()));
    for(const page of pages) await expect(page.locator('.import-receipt')).toContainText('新增 1 筆');await expect.poll(()=>count(f,'trip_bucket_list')).toBe(1);
    await pages[0].reload();await expect(pages[0].locator('.import-history-card')).toHaveCount(1);await pages[0].getByRole('button',{name:'查看收據',exact:true}).click();await expect(pages[0].locator('.import-receipt')).toContainText('新增 1 筆');
    const changed=structuredClone(request);changed.items[0].payload.name_zh='合成異內容';await pages[0].goto(`/trip/${f.trip}/import`);await pages[0].getByText('進階：貼上 JSON',{exact:true}).click();await pages[0].getByLabel('貼上 JSON').fill(JSON.stringify(changed));await pages[0].getByRole('button',{name:'驗證並預覽',exact:true}).click();await expect(pages[0].getByRole('main').getByRole('alert')).toContainText('同一批次已有不同內容');
    const owner=serviceFor(f,f.owner),member=serviceFor(f,f.member);
    const draft=adaptCandidateReply('{"candidates":[{"name":"合成過期預覽"}]}',f.trip,{requestId:randomUUID(),pastedOn:'2026-12-27'});
    const p=await member.service.preview(member.actor,JSON.stringify(draft));await importRpc(member.client,'app_import_prepare',{p_trip:f.trip,p_preview:p});
    const req=structuredClone(draft);req.request_id=randomUUID();req.items[0].payload.name_zh='合成改變資料版本';const next=await owner.service.preview(owner.actor,JSON.stringify(req));await importRpc(owner.client,'app_import_prepare',{p_trip:f.trip,p_preview:next});await owner.service.apply(owner.actor,next,['candidate-1'],next.hash);
    await expect(member.service.apply(member.actor,p,['candidate-1'],p.hash)).rejects.toThrow(/invalidated|VERSION_CONFLICT/);
    const fresh=await member.service.preview(member.actor,JSON.stringify(draft));await importRpc(member.client,'app_import_prepare',{p_trip:f.trip,p_preview:fresh});
    await importRpc(owner.client,'app_remove_trip_participant',{p_trip:f.trip,p_member:f.member.member});
    await expect(member.service.apply(member.actor,fresh,['candidate-1'],fresh.hash)).rejects.toThrow(/FORBIDDEN|Permission/);
    expect(count(f,'trip_bucket_list')).toBe(2);
  } finally {for(const context of contexts) await context.close();}
});
test('A02 A04 A05: dependency rejection, companion vote/private note, human Day 2 placement and safe undo',async({page})=>{
  test.setTimeout(240_000);const f=await makeFixture(),s=localStatus(),owner=serviceFor(f,f.owner);
  const request=adaptCandidateReply(JSON.stringify(aiSample),f.trip,{requestId:randomUUID(),pastedOn:'2026-12-27'});
  let p:Preview=await owner.service.preview(owner.actor,JSON.stringify(request));await importRpc(owner.client,'app_import_prepare',{p_trip:f.trip,p_preview:p});
  const receipt:Receipt=await owner.service.apply(owner.actor,p,['candidate-1','candidate-2','candidate-3'],p.hash);
  const [untouched,edited,scheduled]=['candidate-1','candidate-2','candidate-3'].map(ref=>receipt.committed[ref]);expect(count(f,'trip_bucket_list')).toBe(3);
  // A dependency must never be silently added.
  const deps=structuredClone(request);deps.request_id=randomUUID();deps.items=deps.items.slice(3,5);deps.items[1].depends_on=[deps.items[0].client_ref];
  p=await owner.service.preview(owner.actor,JSON.stringify(deps));await importRpc(owner.client,'app_import_prepare',{p_trip:f.trip,p_preview:p});
  await expect(owner.service.apply(owner.actor,p,[deps.items[1].client_ref],p.hash)).rejects.toThrow(/dependency/);expect(count(f,'trip_bucket_list')).toBe(3);
  await preventExternalTraffic(page);await signIn(page,f.member);await page.goto(`/trip/${f.trip}/plan`);await showCandidates(page);
  const card=page.getByTestId(`candidate-${edited}`);await card.getByRole('radiogroup',{name:'合成首爾咖啡 我的意見'}).getByRole('radio',{name:'必去',exact:true}).click();
  await expect.poll(()=>count(f,'candidate_votes')).toBe(1);
  // Existing own-user RPC stores the companion's private note; only synthetic data.
  const version=Number(sql(s.DB_URL,`select version from trips where id=${q(f.trip)};`,{readonly:true}).trim());
  const note=await rpc(s,f.member,'app_pretrip_write',{p_trip:f.trip,p_action:'private_note',p_data:{candidateId:edited,privateNote:'合成旅伴私人提醒'},p_expected_version:version});expect(note.ok).toBe(true);
  const patch=await http(s.API_URL,`/rest/v1/trip_bucket_list?id=eq.${edited}`,s.ANON_KEY,{method:'PATCH',token:f.member.session.access_token,body:{title:'合成旅伴修改咖啡'}});expect(patch.ok).toBe(true);
  await page.reload();await showCandidates(page);await card.getByText('更多',{exact:true}).click();await expect(card).toContainText('合成旅伴私人提醒');
  await logout(page);await signIn(page,f.owner);await page.goto(`/trip/${f.trip}/plan`);await showCandidates(page);await card.getByText('更多',{exact:true}).click();await expect(card).not.toContainText('合成旅伴私人提醒');
  const panel=page.getByRole('region',{name:'候選與方案'});await openPlanManagement(panel);await panel.getByLabel('新方案名稱').fill('合成方案');await panel.getByRole('button',{name:'建立方案',exact:true}).click();
  const scheduledCard=page.getByTestId(`candidate-${scheduled}`);await scheduledCard.getByRole('button',{name:'安排至此方案：排入',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:/^Day 2 /}).click();await page.getByLabel('安排時間（可留空）',{exact:true}).fill('13:45');await page.getByRole('button',{name:'確認排入',exact:true}).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect.poll(()=>count(f,'trip_itinerary')).toBe(1);
  await expect.poll(()=>sql(s.DB_URL,`select day||'/'||start_time from trip_itinerary where trip_id=${q(f.trip)};`,{readonly:true}).trim()).toBe('2/13:45:00');
  await shot(page,'ai-A04-vote-human-placement');
  const undo=await owner.service.undo(owner.actor,request,receipt.batchId);expect(undo.undoableIds).toEqual([untouched]);expect(undo.protectedRows.map(r=>r.id).sort()).toEqual([edited,scheduled].sort());
  expect(count(f,'trip_bucket_list')).toBe(2);expect(count(f,'trip_itinerary')).toBe(1);expect(count(f,'candidate_private_notes')).toBe(1);
  expect(sql(s.DB_URL,`select note from candidate_private_notes where candidate_id=${q(edited)} and member_id=${q(f.member.member)};`,{readonly:true}).trim()).toBe('合成旅伴私人提醒');
  const again=await owner.service.undo(owner.actor,request,receipt.batchId);expect(again.undoableIds).toHaveLength(0);expect(again.noopIds).toContain(untouched);
  await page.goto(`/trip/${f.trip}/import`);await page.getByRole('button',{name:'查看收據',exact:true}).click();await page.getByRole('button',{name:'撤銷批次',exact:true}).click();await expect(page.getByRole('heading',{name:'未撤銷的項目',exact:true})).toBeVisible();await shot(page,'ai-A05-protected-undo');
});
