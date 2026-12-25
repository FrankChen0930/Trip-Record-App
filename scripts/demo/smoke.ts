import { expect } from '@playwright/test';
import { existsSync } from 'node:fs';
import { launchDemo } from './launcher.ts';
import { banner } from './session.ts';
import { workspaceDirectory } from '../dev/isolated-workspace.mjs';
import { id } from '../../tests/e2e/seed.ts';

async function smoke() {
  const demo = await launchDemo({headless:true,mobile:true});
  try {
    const {page,mock}=demo;
    await expect(page.getByText(banner,{exact:true})).toBeVisible();
    await expect(page.getByRole('heading',{name:'合成韓國行 K01–K03',exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.querySelector('h1')!.getBoundingClientRect().top >= document.getElementById('demo-simulation')!.getBoundingClientRect().bottom)).toBe(true);
    const blocked=await page.evaluate(async()=>{try{await fetch('https://example.test/demo-network-probe');return false;}catch{return true;}});
    expect(blocked).toBe(true);
    expect(mock.blocked).toContain('https://example.test/demo-network-probe');
    expect(await page.evaluate(async()=>{try{await fetch('http://127.0.0.1:59099/demo-local-probe');return false;}catch{return true;}})).toBe(true);

    expect(mock.blocked).toContain('http://127.0.0.1:59099/demo-local-probe');
    const popup=await demo.context.newPage();
    await expect(popup.goto('https://example.test/demo-popup')).rejects.toThrow();
    await popup.close();
    expect(mock.blocked).toContain('https://example.test/demo-popup');
    expect(mock.tables.trip_plans).toHaveLength(2);
    expect(mock.tables.candidate_votes).toHaveLength(2);
    expect(mock.tables.flight_segments[0]).toMatchObject({dep_airport:'TPE',arr_airport:'ICN'});
    expect(mock.tables.lodging_stays).toHaveLength(2);
    expect(mock.tables.trip_expenses.map(e=>e.currency)).toEqual(['KRW','TWD']);
    expect(mock.tables.trip_members.some(m=>m.status==='unbound')).toBe(true);
    await page.goto(demo.baseURL+`/trip/${id(41)}/plan`);
    await expect(page.getByRole('region',{name:'候選與方案'})).toContainText('合成咖啡 弘大分店');
    await page.goto(demo.baseURL+`/trip/${id(41)}/wallet`);
    await expect(page.getByRole('heading',{name:/DEMO101/})).toBeVisible();
    await expect(page.getByRole('heading',{name:'🏨 合成旅館甲'})).toBeVisible();
    await page.goto(demo.baseURL+`/trip/${id(41)}/expense`);
    await expect(page.getByRole('heading',{name:'合成韓元午餐',exact:true})).toBeVisible();
    await expect(page.getByRole('region',{name:'多幣別結算'})).toContainText('缺少匯率');
    await expect(page.locator('.btm-tabs')).toBeVisible();
    expect(await page.evaluate(()=>document.querySelector('.btm-tabs')!.getBoundingClientRect().top >= document.getElementById('demo-simulation')!.getBoundingClientRect().bottom)).toBe(true);
    await page.locator('button.fab-button').click();
    await expect(page.locator('.modal-content')).toBeVisible();
    expect(await page.evaluate(()=>document.querySelector('.modal-content')!.getBoundingClientRect().top >= document.getElementById('demo-simulation')!.getBoundingClientRect().bottom)).toBe(true);
    await page.locator('.modal-content').getByRole('button',{name:'取消',exact:true}).click();
    await page.getByLabel('切換合成帳號').selectOption('beta');
    await expect.poll(()=>mock.currentActor()).toBe('beta');
    await expect(page.getByLabel('切換合成帳號')).toHaveValue('beta');
    await expect(page.getByRole('heading',{name:'合成韓國行 K01–K03',exact:true})).toBeVisible();
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('sb-127-auth-token')!).user.id)).toBe(id(22));
    await page.getByLabel('切換合成帳號').selectOption('guest');
    await expect(page.getByLabel('切換合成帳號')).toHaveValue('guest');
    await expect(page.getByRole('heading',{name:'合成韓國行 K01–K03',exact:true})).toBeVisible();
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('sb-127-auth-token')!).user.id)).toBe(id(23));
    await page.getByLabel('切換合成帳號').selectOption('outsider');
    await expect(page.getByLabel('切換合成帳號')).toHaveValue('outsider');
    await expect(page.getByRole('heading',{name:'合成韓國行 K01–K03',exact:true})).toHaveCount(0);
    await expect(page.getByText(banner,{exact:true})).toBeVisible();
    await page.close();
    expect(demo.consoleMessages.filter(message => /hydrat/i.test(message))).toEqual([]);
    await demo.close();
    expect(demo.context.browser()?.isConnected()).toBe(false);
    expect(existsSync(workspaceDirectory(process.cwd(),'demo-mock'))).toBe(false);
    await expect(fetch(demo.baseURL)).rejects.toThrow();
  } finally { await demo.close(); }
}
await smoke();
