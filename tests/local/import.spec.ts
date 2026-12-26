import { test, expect } from '@playwright/test';
import { makeFixture, signIn, logout, shot, localStatus, preventExternalTraffic } from './support';
import { sql } from '../../scripts/local/common.mjs';
import { literal as q } from '../../scripts/local/verify-support.mjs';

// Real ImportService -> user JWT -> PostgREST -> PostgreSQL through the actual page. Trip is kept.
test('AI import: preview writes nothing, confirm, persistence, replay and protected undo',async({page})=>{
  const s=localStatus(),f=await makeFixture(),t=q(f.trip);
  sql(s.DB_URL,`update trips set name=${q(`LOCAL 匯入 ${f.trip.slice(0,8)}`)},base_currency='KRW' where id=${t};`);
  const count=(query:string)=>Number(sql(s.DB_URL,query,{readonly:true}).trim());
  const candidates=`select count(*) from trip_bucket_list where trip_id=${t};`,memos=`select count(*) from trip_memos where trip_id=${t};`,sources=`select count(*) from import_sources where trip_id=${t};`;
  const source={platform:'blog',url:'https://example.org/seoul',title:'合成攻略',obtained_on:'2026-12-20',visibility:'trip',field:'name_zh'};
  const place=(ref:string,name:string)=>({client_ref:ref,kind:'candidate',payload:{name_zh:name,category:'cafe',address:'合成地址'},sources:[source],depends_on:[]});
  const request={schema_version:'1.0',synthetic:true,request_id:`local-ui-${f.trip}`,mode:'preview',target:{type:'trip',id:f.trip},items:[
    place('cafe-a','合成聖水咖啡'),place('cafe-b','合成延南咖啡'),
    {client_ref:'note',kind:'note',payload:{title:'合成提醒',text:'帶轉接頭'},sources:[],depends_on:[]}]};
  const preview = async () => {
    const chooseAgain = page.getByRole('button', { name: '重新選擇', exact: true });
    if (await chooseAgain.count()) await chooseAgain.click();
    if (!await page.getByLabel('貼上 JSON').isVisible()) {
      await page.getByText('進階：貼上 JSON', { exact: true }).click();
    }
    await page.getByLabel('貼上 JSON').fill(JSON.stringify(request));
    await page.getByRole('button', { name: '驗證並預覽' }).click();
  };
  await preventExternalTraffic(page);await signIn(page,f.owner);await page.goto(`/trip/${f.trip}/import`);
  await expect(page.getByText('本機合成資料庫：匯入與收據會持久保存',{exact:true})).toBeVisible();
  await preview();await expect(page.getByRole('heading',{name:'匯入預覽',exact:true})).toBeVisible();await shot(page,'import-preview');
  expect(count(candidates)).toBe(0);expect(count(memos)).toBe(0);
  await page.getByRole('button',{name:'確認所選項目'}).click();await expect(page.getByRole('dialog')).toContainText('現在寫入 本機合成資料庫');await shot(page,'import-confirm');
  await page.getByRole('dialog').getByRole('button',{name:/^套用至/}).click();await expect(page.getByRole('heading',{name:'匯入收據',exact:true})).toBeVisible();await shot(page,'import-receipt');
  expect(count(candidates)).toBe(2);expect(count(memos)).toBe(1);expect(count(sources)).toBe(2);
  await preview();await expect(page.getByRole('heading',{name:'匯入預覽',exact:true})).toBeVisible();expect(count(candidates)).toBe(2);
  // Someone else votes on one candidate: undo must keep it and say why.
  await logout(page);await signIn(page,f.member);await page.goto(`/trip/${f.trip}/plan`);
  await page.getByRole('radiogroup',{name:'合成聖水咖啡 我的意見'}).getByRole('radio',{name:'必去',exact:true}).click();await expect.poll(()=>count(`select count(*) from candidate_votes where trip_id=${t};`)).toBe(1);await shot(page,'import-candidates');
  await logout(page);await signIn(page,f.owner);await page.goto(`/trip/${f.trip}/import`);
  await page.getByRole('button',{name:'查看收據'}).first().click();await page.getByRole('button',{name:'撤銷批次'}).click();
  await expect(page.getByRole('heading',{name:'未撤銷的項目',exact:true})).toBeVisible();await shot(page,'import-undo');
  expect(count(candidates)).toBe(1);expect(count(memos)).toBe(0);
});
