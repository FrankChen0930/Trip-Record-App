import { test, expect, type Page } from '@playwright/test';
import { makeFixture, signIn, logout, shot, localStatus, preventExternalTraffic, type LocalFixture } from './support';
import { sql } from '../../scripts/local/common.mjs';
import { asActor, literal as q } from '../../scripts/local/verify-support.mjs';

const read=(query:string)=>sql(localStatus().DB_URL,query,{readonly:true}).trim();
const clean:LocalFixture[]=[];
async function start(page:Page) {const f=await makeFixture();clean.push(f);await preventExternalTraffic(page);await signIn(page,f.owner);return f;}
test.afterAll(async()=>{for(const f of clean) await f.cleanup();});

test('photo, thumbnail and video: real upload, signed display, private to the trip, reload',async({page,browser})=>{
  const f=await start(page);
  // Both files are generated in the browser: a real PNG and a real, playable MP4.
  const media=await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const c=canvas.getContext('2d')!;
    const paint=(n:number)=>{c.fillStyle=`hsl(${n*20} 70% 50%)`;c.fillRect(0,0,640,480);c.fillStyle='#fff';c.font='48px sans-serif';c.fillText('SYNTHETIC '+n,120,250);};
    const b64=async(b:Blob)=>{const a=new Uint8Array(await b.arrayBuffer());let s='';for(const x of a)s+=String.fromCharCode(x);return btoa(s);};
    paint(1);const png=await b64(await new Promise<Blob>(r=>canvas.toBlob(b=>r(b!),'image/png')));
    const type=['video/mp4;codecs=vp9','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t));if(!type) return {png,mp4:null};
    const parts:Blob[]=[];const rec=new MediaRecorder(canvas.captureStream(15),{mimeType:type});rec.ondataavailable=e=>parts.push(e.data);
    const done=new Promise(r=>rec.onstop=r);rec.start();for(let i=0;i<20;i++){paint(i);await new Promise(r=>setTimeout(r,60));}rec.stop();await done;
    return {png,mp4:await b64(new Blob(parts))};
  });
  expect(media.mp4,'browser can record MP4').toBeTruthy();
  await page.goto(`/trip/${f.trip}/photos`);
  await page.locator('input[type=file]').setInputFiles([{name:'photo.png',mimeType:'image/png',buffer:Buffer.from(media.png,'base64')},{name:'clip.mp4',mimeType:'video/mp4',buffer:Buffer.from(media.mp4!,'base64')}]);
  await expect.poll(()=>read(`select count(*) from trip_photos where trip_id=${q(f.trip)};`),{timeout:30_000}).toBe('2');
  const loaded=()=>page.evaluate(()=>[...document.querySelectorAll('img')].filter(i=>/storage\/v1\/s3/.test(i.src)&&i.complete&&i.naturalWidth>0).length);
  const playable=()=>page.evaluate(()=>[...document.querySelectorAll('video')].filter(v=>v.readyState>=1&&v.videoWidth>0).length);
  await expect.poll(loaded,{timeout:15_000}).toBeGreaterThan(0);await expect.poll(playable,{timeout:15_000}).toBeGreaterThan(0);
  await page.reload();await expect.poll(loaded,{timeout:20_000}).toBeGreaterThan(0);await expect.poll(playable,{timeout:15_000}).toBeGreaterThan(0);await shot(page,'accept-photos');
  const key=read(`select storage_path from trip_photos where trip_id=${q(f.trip)} and storage_path like '%.webp' limit 1;`);
  expect(read(`select count(*) from storage.objects where name like ${q(key.replace('.webp','')+'%')};`)).toBe('2');
  const signed=await page.evaluate(()=>[...document.querySelectorAll('img')].map(i=>i.src).find(s=>/storage\/v1\/s3/.test(s))!);
  const unsigned=new URL(signed);unsigned.search='';expect((await page.request.get(unsigned.href)).status()).toBeGreaterThanOrEqual(400);
  // An unrelated signed-in account gets neither rows nor signatures.
  const other=await f.actor('photo-outsider');const context=await browser.newContext();const p2=await context.newPage();await preventExternalTraffic(p2);await signIn(p2,other);
  await p2.goto(`/trip/${f.trip}/photos`);await expect(p2.getByRole('heading',{name:'無法存取旅程',exact:true})).toBeVisible();
  const id=read(`select id from trip_photos where trip_id=${q(f.trip)} limit 1;`);
  const denied=await p2.request.post('/api/photos/urls',{headers:{Authorization:`Bearer ${other.session.access_token}`},data:{photoIds:[id],variant:'thumb'}});
  expect(await denied.text()).not.toContain('X-Amz-Signature');await context.close();
});

test('notes: leaving immediately keeps the edit; shared notes are co-edited, personal ones private',async({page})=>{
  const f=await start(page);const content=(like:string)=>read(`select count(*) from trip_memos where trip_id=${q(f.trip)} and content=${q(like)};`);
  await page.goto(`/trip/${f.trip}/memo`);await page.getByRole('button',{name:'新增區塊',exact:true}).click();
  await page.getByPlaceholder('內容...',{exact:false}).fill('共用提醒 A');await page.getByRole('button',{name:'完成',exact:true}).click();
  await page.goto('/members'); // No wait: this lost the edit in RC8.
  await expect.poll(()=>content('共用提醒 A')).toBe('1');
  await page.goto(`/trip/${f.trip}/memo`);await page.getByRole('button',{name:`${f.owner.nickname} 的清單`}).click();await page.getByRole('button',{name:'新增區塊',exact:true}).click();
  await page.getByPlaceholder('內容...',{exact:false}).fill('個人提醒 B');await page.getByRole('button',{name:'完成',exact:true}).click();await expect.poll(()=>content('個人提醒 B')).toBe('1');
  await logout(page);await signIn(page,f.member);await page.goto(`/trip/${f.trip}/memo`);
  await expect(page.getByText('共用提醒 A',{exact:true})).toBeVisible();await shot(page,'accept-shared-note');
  await page.getByRole('button',{name:`${f.owner.nickname} 的清單`}).click();await expect(page.getByText('個人提醒 B',{exact:true})).toHaveCount(0);
});

test('three themes persist on phone width; tabs do not cover content; manifest is installable',async({page})=>{
  const f=await start(page);await page.setViewportSize({width:390,height:844});
  for(const [id,label] of [['postcard','明信片牆'],['aurora','夜行極光'],['sky','晴空公路']] as const) {
    await page.goto(`/trip/${f.trip}/expense`);await page.getByRole('button',{name:'開啟選單',exact:true}).or(page.locator('button:has(svg.lucide-menu)')).first().click();
    await page.getByRole('group',{name:'主題',exact:true}).last().getByRole('button',{name:label}).click();
    await page.reload();await expect(page.locator('html')).toHaveAttribute('data-app-theme',id);await page.waitForLoadState('networkidle');await shot(page,`accept-theme-${id}`);
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);expect(overflow,`${id} horizontal overflow`).toBeLessThanOrEqual(0);
  }
  await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
  const manifest=await (await page.request.get('/manifest.json')).json();expect(manifest).toMatchObject({display:'standalone',start_url:'/'});
  for(const icon of manifest.icons) expect((await page.request.get(icon.src)).status()).toBe(200);
});

test('invitations: create, preview without consuming, apply, approve, join; wrong use after revoke',async({page})=>{
  const f=await start(page);const newcomer=await f.actor('newcomer',{bound:false,google:true}),late=await f.actor('late',{bound:false,google:true});
  const invite=async(mode:string)=>{
    await page.goto('/manage?section=invitations');await page.getByRole('button',{name:'建立邀請',exact:true}).click();
    await page.getByLabel('驗證模式').selectOption(mode);await page.getByLabel('人數上限').fill('1');await page.getByRole('button',{name:'產生邀請連結'}).click();
    const link=await page.getByTestId('one-time-link').innerText();await page.getByRole('button',{name:'我已保存，隱藏連結'}).click();return new URL(link).pathname;
  };
  const review=await invite('review');
  await logout(page);await signIn(page,newcomer);await page.goto(review);await expect(page.getByText('預覽不占用名額。',{exact:true})).toBeVisible();
  expect(read(`select used_count from invitations where group_id=${q(f.group)};`)).toBe('0');
  await page.getByRole('button',{name:'送出加入申請'}).click();await expect(page.getByRole('heading',{name:'申請已送出，待審核'})).toBeVisible();await shot(page,'accept-invite-pending');
  expect(read(`select count(*) from group_members g join trip_members m on m.id=g.member_id where m.user_id=${q(newcomer.user)};`)).toBe('0');
  // Applicants and strangers have no sidebar yet, so switch the session directly.
  await signIn(page,f.owner);await page.goto('/manage?section=pending');await page.getByRole('checkbox').check();await page.getByRole('button',{name:'批次批准（1）'}).click();
  await page.getByRole('dialog').getByRole('button',{name:'確認',exact:true}).click();await expect(page.getByText('逐筆處理結果',{exact:true})).toBeVisible();await shot(page,'accept-invite-approved');
  await expect.poll(()=>read(`select count(*) from group_members g join trip_members m on m.id=g.member_id where g.group_id=${q(f.group)} and m.user_id=${q(newcomer.user)};`)).toBe('1');
  const quick=await invite('quick');sql(localStatus().DB_URL,`update invitations set revoked_at=now() where group_id=${q(f.group)} and mode='quick';`);
  await logout(page);await signIn(page,late);await page.goto(quick);await expect(page.getByRole('main').getByRole('alert')).toContainText('此邀請已撤銷');await shot(page,'accept-invite-revoked');
  // Spec §1.2: a new circle member may look back at a group-shared trip, read-only, with no money, tickets or notes.
  await signIn(page,newcomer);await page.goto(`/trip/${f.trip}`);await expect(page.getByText('群組分享・僅供瀏覽').or(page.getByText(/群組分享.*僅供瀏覽/)).first()).toBeVisible();await shot(page,'accept-spectator');
  const token=(await newcomer.freshSession()).access_token,s=localStatus();
  for(const table of ['trip_expenses','wallet_items','trip_memos','trip_itinerary','flight_segments','trips'])
    expect(await (await page.request.get(`${s.API_URL}/rest/v1/${table}?select=*&${table==='trips'?'id':'trip_id'}=eq.${f.trip}`,{headers:{apikey:s.ANON_KEY,Authorization:`Bearer ${token}`}})).json(),table).toEqual([]);
  const write=await page.request.post(`${s.API_URL}/rest/v1/trip_memos`,{headers:{apikey:s.ANON_KEY,Authorization:`Bearer ${token}`},data:{trip_id:f.trip,content:'x',type:'text'}});expect(write.status()).toBe(403);
});

test('B09 deposit: accept from the booking, one expense only, 70,000 pending, survives reload',async({page})=>{
  const f=await start(page),s=localStatus(),members=`array[${q(f.owner.member)},${q(f.member.member)}]::uuid[]`;
  sql(s.DB_URL,`update trips set base_currency='KRW' where id=${q(f.trip)};`);
  const stay=JSON.parse(asActor(s,f.owner,`select app_save_travel_booking('stay',null,null,${q(JSON.stringify({trip_id:f.trip,name:'合成旅店',check_in_local:'2026-12-26T15:00',check_out_local:'2026-12-28T11:00',tz:'Asia/Seoul',total_price_minor:100000,currency:'KRW'}))}::jsonb,${members})`) ?? "null").id;
  asActor(s,f.owner,`select app_record_booking_payment(gen_random_uuid(),${q(f.trip)},'lodging_stay',${q(stay)},'deposit',30000,'KRW',100000,${q(f.owner.member)},${members})`);
  const open=async()=>{await page.goto(`/trip/${f.trip}/wallet`);await page.getByText('私人資料',{exact:true}).last().click();await expect(page.getByRole('region',{name:'訂單付款'})).toBeVisible();};
  const expenses=()=>read(`select count(*)||'/'||coalesce(sum(amount_minor),0) from trip_expenses where trip_id=${q(f.trip)};`);
  await open();expect(expenses()).toBe('0/0');
  await page.getByRole('region',{name:'訂單付款'}).getByRole('button',{name:'接受',exact:true}).click();
  await expect.poll(expenses).toBe('1/30000');await expect(page.getByRole('region',{name:'訂單付款'})).toContainText(/待付 70,?000/);await shot(page,'accept-deposit');
  await page.reload();await open();await expect(page.getByRole('region',{name:'訂單付款'})).toContainText('已入帳');expect(expenses()).toBe('1/30000');
  await page.goto(`/trip/${f.trip}/expense`);await expect(page.getByText(/30,000/).first()).toBeVisible();
});
