import { test, expect, id } from './mock';
import { showCandidates } from '../helpers/plan-controls';
import { mkdirSync, writeFileSync } from 'node:fs';
test.use({ phase1: true, member: 21, baseURL: `http://127.0.0.1:${process.env.TRIP_E2E_PHASE1_PORT}` });
for (const width of [390, 1440]) test(`ten candidates stay in place while voting at ${width}`, async ({ page, mock }, info) => {
  await page.setViewportSize({ width, height: 844 });
  Object.assign(mock.tables.trips.find(t => t.id === id(41))!, { legacy_eligible: false, lifecycle: 'planning', active_plan_id: id(950) });
  mock.tables.trip_participants.push({ trip_id: id(41), member_id: id(21), kind: 'group_member' }, { trip_id: id(41), member_id: id(22), kind: 'cross_group' });
  mock.tables.trip_plans.push({ id: id(950), trip_id: id(41), name: '合成方案', version: 1 });
  mock.tables.trip_bucket_list = Array.from({length:10}, (_, i) => ({ id:id(960+i), trip_id:id(41), title:`合成候選 ${i+1}`, category:'cafe', price:0, created_at:`2026-12-01T00:00:${String(i).padStart(2,'0')}Z` }));
  await page.goto(`/trip/${id(41)}/plan`); await showCandidates(page);
  const cards = page.getByTestId(/^candidate-/);
  await expect(cards).toHaveCount(10);
  const stage = process.env.FINISH_BASELINE ? 'before' : 'after';
  mkdirSync('test-results/finish', {recursive:true});
  await page.screenshot({path:`test-results/finish/${stage}-candidates-${width}-${info.project.name}.png`});
  const measure = () => cards.evaluateAll(nodes => {
    const panel = nodes[0].closest('.plan-candidates')!;
    const bounds=panel.getBoundingClientRect();
    return { fullyVisible:nodes.filter(n=>n.getBoundingClientRect().top>=bounds.top && n.getBoundingClientRect().bottom<=Math.min(bounds.bottom,844)).length, cardHeight:nodes[0].getBoundingClientRect().height, firstScreen:nodes.filter(n=>n.getBoundingClientRect().top<Math.min(bounds.bottom,844)).length, scrollTop:panel.scrollTop };
  });
  const start = await measure();
  for(let i=0;i<10;i++) {
    const card = cards.nth(i), button=card.getByRole('radio',{name:'必去',exact:true});
    await button.scrollIntoViewIfNeeded();
    const next = i<9 ? cards.nth(i+1) : card;
    const before = await next.boundingBox();
    if(!process.env.FINISH_BASELINE) mock.tables.trip_bucket_list.reverse();
    await button.click();
    await expect(button).toHaveAttribute('aria-checked','true');
    await expect(card.getByRole('radiogroup')).not.toHaveAttribute('aria-busy','true');
    if(!process.env.FINISH_BASELINE) expect((await next.boundingBox())!.y).toBeCloseTo(before!.y,0);
    if(i===4) writeFileSync(`test-results/finish/${stage}-metrics-${width}-${info.project.name}.json`,JSON.stringify({start,afterFive:await measure()},null,2));
  }
  if(!process.env.FINISH_BASELINE) {
    await page.getByRole('combobox',{name:'候選清單',exact:true}).selectOption('__unvoted__');
    await expect(cards).toHaveCount(0);
    await page.getByRole('combobox',{name:'候選清單',exact:true}).selectOption('');
    await expect(cards).toHaveCount(10);
    await cards.first().getByRole('button',{name:'撤回',exact:true}).click();
    await expect(cards.first()).toContainText('我還沒投');
    await expect(cards.first().getByRole('radiogroup')).not.toHaveAttribute('aria-busy','true');
    expect(mock.tables.candidate_votes.some(v=>v.candidate_id===id(960)&&v.member_id===id(21))).toBe(false);
    await page.getByRole('combobox',{name:'候選清單',exact:true}).selectOption('__unvoted__');
    await expect(cards).toHaveCount(1);
    await cards.first().getByRole('radio',{name:'必去',exact:true}).click();
    await expect(cards.first().getByRole('radiogroup')).not.toHaveAttribute('aria-busy','true');
    await expect(cards).toHaveCount(1);
    await page.getByRole('combobox',{name:'候選清單',exact:true}).selectOption('');
    await cards.first().getByRole('button',{name:'安排至此方案：排入',exact:true}).click();
    await page.getByRole('dialog').getByRole('button',{name:/^Day 2 /}).click();
    await page.getByLabel('安排時間（可留空）',{exact:true}).fill('13:45');
    await page.getByRole('button',{name:'確認排入',exact:true}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(mock.tables.trip_itinerary.find(row=>row.candidate_id===id(960))).toMatchObject({day:2,start_time:'13:45'});
    for(const viewport of [360,390,430,1440]) for(const theme of ['sky','postcard','aurora']) {
      await page.setViewportSize({width:viewport,height:844});
      await page.evaluate(value=>document.documentElement.dataset.appTheme=value,theme);
      await expect(page.locator('html')).toHaveAttribute('data-app-theme',theme);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      const radio=cards.first().getByRole('radio',{name:'必去',exact:true});
      await radio.scrollIntoViewIfNeeded();
      const box=await radio.boundingBox();expect(box!.width).toBeGreaterThanOrEqual(44);expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  }
});
