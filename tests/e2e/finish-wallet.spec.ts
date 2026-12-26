import { test, expect, id } from './mock';
import { mkdirSync } from 'node:fs';
test.use({ baseURL: `http://127.0.0.1:${process.env.TRIP_E2E_TRAVEL_PORT}` });
for(const width of [390,1440]) test(`wallet actions reflect available details at ${width}`,async({page,mock},info)=>{
  await page.setViewportSize({width,height:844});
  mock.tables.wallet_items.push({id:id(980),trip_id:id(41),title:'合成入場預約',category:'ticket',created_by:id(22),version:1,use_local:'2027-01-16T14:00',tz:'Asia/Seoul',reservation_status:'reserved',payment_status:'paid',ticket_status:'not_received'});
  mock.tables.wallet_item_holders.push({wallet_item_id:id(980),member_id:id(22)});
  mock.tables.booking_private_details.push({id:id(981),owner_member_id:id(22),ref_type:'wallet_item',ref_id:id(980),booking_code:'SYNTHETIC-HIDDEN-CODE',ticket_url:'https://example.test/synthetic-ticket.pdf',shared_with:[],version:1});
  await page.goto(`/trip/${id(41)}/wallet`);
  await expect(page.getByRole('heading',{name:'合成入場預約',exact:true})).toBeVisible();
  await expect(page.getByText('SYNTHETIC-HIDDEN-CODE',{exact:true})).toHaveCount(0);
  const stage=process.env.FINISH_BASELINE?'before':'after';mkdirSync('test-results/finish',{recursive:true});
  await page.screenshot({path:`test-results/finish/${stage}-wallet-${width}-${info.project.name}.png`});
  await page.getByRole('button',{name:new RegExp(`合成入場預約.*${process.env.FINISH_BASELINE?'開啟票券':'查看詳情'}`)}).click();
  if(process.env.FINISH_BASELINE) {
    // Cover private data before collecting a baseline image.
    await page.addStyleTag({content:'.travel-private-fields dd span {visibility:hidden}'});
  } else {
    await expect(page.getByText('SYNTHETIC-HIDDEN-CODE',{exact:true})).toHaveCount(0);
    await expect(page.getByRole('link',{name:'開啟文件',exact:true})).toHaveAttribute('href','https://example.test/synthetic-ticket.pdf');
  }
  await page.screenshot({path:`test-results/finish/${stage}-detail-${width}-${info.project.name}.png`});
  if(!process.env.FINISH_BASELINE){
    await page.getByRole('button',{name:'顯示票碼',exact:true}).click();
    await expect(page.getByText('SYNTHETIC-HIDDEN-CODE',{exact:true})).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  if(!process.env.FINISH_BASELINE) {
    const entry=page.getByRole('button',{name:/合成入場預約.*查看詳情/});
    await expect(entry).toBeFocused();
    for(const viewport of [360,390,430,1440]) for(const theme of ['sky','postcard','aurora']) {
      await page.setViewportSize({width:viewport,height:844});
      await page.evaluate(value=>document.documentElement.dataset.appTheme=value,theme);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await entry.scrollIntoViewIfNeeded();
      const box=await entry.boundingBox();expect(box!.width).toBeGreaterThanOrEqual(44);expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  }
});
test('paid reservation with no usable document has no invented ticket action', async({page,mock})=>{
  mock.tables.wallet_items.push({id:id(982),trip_id:id(41),title:'合成無文件預約',category:'restaurant',created_by:id(22),version:1,reservation_status:'reserved',payment_status:'paid',ticket_status:'not_received'});
  mock.tables.wallet_item_holders.push({wallet_item_id:id(982),member_id:id(22)});
  mock.tables.booking_private_details.push({id:id(983),owner_member_id:id(22),ref_type:'wallet_item',ref_id:id(982),ticket_url:'javascript:alert(1)',file_path:'private/storage-key',shared_with:[],version:1});
  await page.goto(`/trip/${id(41)}/wallet`);
  await page.getByRole('button',{name:/合成無文件預約.*查看詳情/}).click();
  await expect(page.getByText('尚無可開啟的文件或票碼。',{exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:/開啟/})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'顯示票碼',exact:true})).toHaveCount(0);
});
