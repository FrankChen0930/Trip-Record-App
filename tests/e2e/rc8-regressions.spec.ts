import { showBoard, showCandidates } from '../helpers/plan-controls';
import { test, expect, id } from './mock';
import { installSessionTaskClock, advanceSessionTasks, expectPendingSessionTasks } from './sessionTaskClock';
for (const target of ['trip_itinerary','trip_accommodations','trip_bucket_list']) {
  test(`RC8 plan ${target} failure shows retry and no empty editable board`, async ({ page }) => {
    let failed = true;
    await page.route(`**/rest/v1/${target}*`, route => failed && route.request().method() === 'GET'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Synthetic read failure' }) })
      : route.fallback());
    await page.goto(`/trip/${id(41)}/plan`);await showBoard(page);
    await expect(page.getByRole('alert').filter({ hasText: '規劃資料載入失敗' }).locator('p')).toHaveText('規劃資料載入失敗，請重試');
    await expect(page.getByTitle('手動新增', { exact: true })).toHaveCount(0);
    failed = false;
    await page.getByRole('button', { name: '重試', exact: true }).click();
    await expect(page.getByTitle('手動新增', { exact: true })).toBeVisible();
    await showBoard(page);
    await expect(page.getByText('Synthetic Korea restaurant', { exact: true })).toBeVisible();
  });
}
for (const count of [0,1,2]) {
  test(`RC8 ticket editor handles ${count} legacy rows without on_conflict`, async ({ page, mock }) => {
    const name='FixtureBeta';
    mock.tables.trip_member_ticket_status=mock.tables.trip_member_ticket_status.filter(r=>r.itinerary_id!==id(51)||r.member_name!==name);
    for(let i=0;i<count;i++) mock.tables.trip_member_ticket_status.push({id:id(920+i),itinerary_id:id(51),member_name:name,ticket_link:null,is_ready:false});
    await page.goto(`/trip/${id(41)}`);
    const member=page.locator('.detail-ticket-member').filter({has:page.locator('.detail-ticket-row span').filter({hasText:name})});
    await member.getByRole('button',{name:'傳連結',exact:true}).click();
    await member.getByRole('textbox',{name:`${name} 的取票網址`}).fill('https://example.test/demo-ticket');
    await member.getByRole('button',{name:'儲存',exact:true}).click();
    await expect.poll(()=>mock.writes.filter(w=>w.table==='trip_member_ticket_status').length).toBe(1);
    const write=mock.writes.find(w=>w.table==='trip_member_ticket_status')!;
    expect(write.method).toBe(count?'PATCH':'POST');
    expect(write.query).not.toContain('on_conflict');
    expect(mock.tables.trip_member_ticket_status.filter(r=>r.itinerary_id===id(51)&&r.member_name===name)).toHaveLength(count||1);
    expect(mock.tables.trip_member_ticket_status.filter(r=>r.itinerary_id===id(51)&&r.member_name===name).every(r=>r.ticket_link==='https://example.test/demo-ticket')).toBe(true);
  });
}
test('RC8 journal late save refetch preserves newer dirty draft',async({page,mock})=>{
  await installSessionTaskClock(page);
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  let held=false;
  await page.route('**/rest/v1/trip_journals*',async route=>{
    if(route.request().method()!=='POST'||held)return route.fallback();
    held=true; await gate; await route.fallback();
  });
  await page.goto(`/trip/${id(41)}/journal`);
  const editor=page.locator('.journal-editor');
  await expect(editor).toHaveValue('Synthetic Korea planning journal');
  await editor.fill('Demo draft v1');
  await advanceSessionTasks(page);
  await expect.poll(()=>held).toBe(true);
  await editor.fill('Demo draft v2'); release();
  await expect.poll(()=>mock.writes.filter(w=>w.table==='trip_journals').length).toBe(1);
  await expect(editor).toHaveValue('Demo draft v2');
  await expectPendingSessionTasks(page, 1);
  await advanceSessionTasks(page);
  await expect.poll(()=>mock.writes.filter(w=>w.table==='trip_journals').length).toBe(2);
  await expect(editor).toHaveValue('Demo draft v2');
});
test('RC8 accommodation editing survives a remote refetch',async({page,mock})=>{
  await page.goto(`/trip/${id(41)}/plan`);await showBoard(page);
  const cell=page.locator('div.border-b.border-r').filter({has:page.getByRole('heading',{name:'Synthetic Korea hotel',exact:true})});
  await expect(cell).toBeVisible();
  await cell.getByRole('button').click();
  await page.getByPlaceholder('住宿名稱').first().fill('Demo unsaved stay');
  const stay=mock.tables.trip_accommodations.find(r=>r.trip_id===id(41))!;
  stay.name='Demo remote stay';
  const refetched=page.waitForResponse(response=>response.request().method()==='GET'&&response.url().includes('/rest/v1/trip_accommodations'));
  await showCandidates(page);await page.getByTitle('手動新增', { exact: true }).click();
  await page.getByPlaceholder('名稱 (例如: 春水堂)').fill('Demo refetch bucket');
  await page.locator('.modal-content').getByRole('button', { name: '新增', exact: true }).click();await showBoard(page);
  await refetched;
  await expect(page.getByPlaceholder('住宿名稱').first()).toHaveValue('Demo unsaved stay');
});

test('R11 dirty accommodation survives background error and retry; writes stay disabled', async ({ page, mock }) => {
  let failed = false;
  await page.route('**/rest/v1/trip_accommodations*', route => failed && route.request().method() === 'GET'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Synthetic background failure' }) })
    : route.fallback());
  await page.goto(`/trip/${id(41)}/plan`);await showBoard(page);
  const cell = page.locator('div.border-b.border-r').filter({ has: page.getByRole('heading', { name: 'Synthetic Korea hotel', exact: true }) });
  await cell.getByRole('button').click();
  const editor = page.getByPlaceholder('住宿名稱').first();
  await editor.fill('Demo stay draft through error');
  failed = true;
  await showCandidates(page);await page.getByTitle('手動新增', { exact: true }).click();
  await page.getByPlaceholder('名稱 (例如: 春水堂)').fill('Demo trigger background error');
  await page.locator('.modal-content').getByRole('button', { name: '新增', exact: true }).click();await showBoard(page);
  await expect(page.getByRole('alert').filter({ hasText: '規劃資料更新失敗' })).toContainText('規劃資料更新失敗');
  await expect(page.locator('.modal-overlay')).toHaveCount(0);
  await expect(editor).toHaveValue('Demo stay draft through error');
  await expect(editor).toBeDisabled();
  await showCandidates(page);await expect(page.getByTitle('手動新增', { exact: true })).toBeDisabled();await showBoard(page);
  await expect(editor.locator('..').getByRole('button', { name: '儲存', exact: true })).toBeDisabled();
  expect(mock.writes.filter(w => w.table === 'trip_accommodations')).toHaveLength(0);
  failed = false;
  await page.getByRole('button', { name: '重試', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: '規劃資料更新失敗' })).toHaveCount(0);
  await expect(editor).toBeEnabled();
  await expect(editor).toHaveValue('Demo stay draft through error');
  await editor.locator('..').getByRole('button', { name: '儲存', exact: true }).click();
  await expect.poll(() => mock.tables.trip_accommodations.find(r => r.trip_id === id(41))?.name).toBe('Demo stay draft through error');
});

test('R11 journal serializes a backend that would complete v2 before delayed v1', async ({ page, mock }) => {
  await installSessionTaskClock(page);
  const contents: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/rest/v1/trip_journals*', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    const content = route.request().postDataJSON().content as string;
    contents.push(content);
    if (content === 'Demo delayed v1') await gate;
    // If v2 escapes serialization it completes immediately, ahead of held v1.
    await route.fallback();
  });
  await page.goto(`/trip/${id(41)}/journal`);
  const editor = page.locator('.journal-editor');
  await expect(editor).toHaveValue('Synthetic Korea planning journal');
  await editor.fill('Demo delayed v1');
  await advanceSessionTasks(page);
  await expect.poll(() => contents).toEqual(['Demo delayed v1']);
  await editor.fill('Demo latest v2');
  await advanceSessionTasks(page); // expire v2's debounce while v1 is held
  expect(contents).toEqual(['Demo delayed v1']);
  expect(mock.writes.filter(w => w.table === 'trip_journals')).toHaveLength(0);
  await expect(editor).toHaveValue('Demo latest v2');
  release();
  await expect.poll(() => mock.writes.filter(w => w.table === 'trip_journals').length).toBe(2);
  await expect.poll(() => mock.tables.trip_journals.find(r => r.trip_id === id(41) && r.day === 1)?.content).toBe('Demo latest v2');
  await expect(editor).toHaveValue('Demo latest v2');
});

test('R11 day-switch save failure restores the original journal and supports retry', async ({ page, mock }) => {
  await installSessionTaskClock(page);
  let failed = true;
  await page.route('**/rest/v1/trip_journals*', route => failed && route.request().method() === 'POST'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Synthetic save failure' }) })
    : route.fallback());
  await page.goto(`/trip/${id(41)}/journal`);
  const editor = page.locator('.journal-editor');
  await expect(editor).toHaveValue('Synthetic Korea planning journal');
  await editor.fill('Demo recoverable day one');
  await page.getByRole('button', { name: /^第 2 天/ }).click();
  await expect(page.locator('.toast-container')).toContainText('自動儲存失敗');
  await page.getByRole('button', { name: /^第 1 天/ }).click();
  await expect(editor).toHaveValue('Demo recoverable day one');
  failed = false;
  await page.getByRole('button', { name: '重試儲存', exact: true }).click();
  await expect.poll(() => mock.tables.trip_journals.find(r => r.trip_id === id(41) && r.day === 1)?.content).toBe('Demo recoverable day one');
  await expect(page.getByRole('button', { name: '重試儲存', exact: true })).toHaveCount(0);
});
