import type { Page, BrowserContext } from 'playwright';
import { installMockBackend } from '../../tests/e2e/mock-backend.ts';
import { id, type Row } from '../../tests/e2e/seed.ts';
export const banner = '模擬模式：資料只存在這個視窗，關閉即消失；不代表真實資料庫已驗證';
export const actors = { alpha: 21, beta: 22, guest: 23, outsider: 25 } as const;
export type Actor = keyof typeof actors;
export function seedKorea(tables: Record<string, Row[]>) {
  const trip = tables.trips.find(t => t.id === id(41))!;
  Object.assign(trip, { name: '合成韓國行 K01–K03', start_date: '2027-01-16', end_date: '2027-01-20', lifecycle: 'ongoing', legacy_eligible: false, base_currency: 'TWD', active_plan_id: id(800) });
  tables.trip_members.push({ id: id(25), nickname: '合成圈外人', real_name: '合成圈外人', user_id: id(25), email: 'outsider@example.test', status: 'active', role: 'member', platform_role: 'member' });
  tables.trip_participants.push(...[21,22,23,24].map(n => ({ trip_id: trip.id, member_id: id(n), kind: n === 23 ? 'one_off' : 'group_member' })));
  tables.group_members = tables.group_members.filter(g => g.member_id !== id(23));
  for (const [n, nickname] of [[21,'合成甲'],[22,'合成乙'],[23,'合成單次旅伴']] as const) Object.assign(tables.trip_members.find(m => m.id === id(n))!, { nickname, real_name: nickname, email: `${n}@example.test` });
  tables.trip_plans.push({id:id(800),trip_id:trip.id,name:'A 城市散步'}, {id:id(801),trip_id:trip.id,name:'B 雨天備案'});
  tables.trip_bucket_list = [
    {id:id(810),trip_id:trip.id,title:'合成咖啡 弘大分店',category:'cafe',price:8000,intent:'want',address:'合成路一號'},
    {id:id(811),trip_id:trip.id,title:'合成咖啡 江南分店',category:'cafe',price:9000,intent:'maybe',address:'合成路二號'},
    {id:id(812),trip_id:trip.id,title:'合成展館',category:'attraction',price:0,intent:'want'},
  ];
  tables.candidate_votes.push(...[21,22].map((n,i)=>({trip_id:trip.id,candidate_id:id(810),member_id:id(n),preference:i ? 0 : 3})));
  tables.candidate_private_notes.push({trip_id:trip.id,candidate_id:id(810),member_id:id(21),note:'合成私人備註',source_url:'https://example.test/private'});
  tables.trip_itinerary = tables.trip_itinerary.filter(i=>i.trip_id!==trip.id);
  for (const [index, plan] of [800,801].entries()) tables.trip_itinerary.push({id:id(820+index),trip_id:trip.id,plan_id:id(plan),candidate_id:id(810+index),day:1,start_time:null,end_time:null,location:index?'合成咖啡 江南分店':'合成咖啡 弘大分店',transport_type:'步行',item_type:'activity',lat:null,lng:null});
  tables.trip_accommodations = tables.trip_accommodations.filter(s=>s.trip_id!==trip.id);
  tables.flight_segments.push({id:id(830),trip_id:trip.id,created_by:id(21),version:1,flight_no:'DEMO101',dep_airport:'TPE',arr_airport:'ICN',dep_local:'2027-01-16T08:00',dep_tz:'Asia/Taipei',arr_local:'2027-01-16T11:30',arr_tz:'Asia/Seoul'});
  for(const n of [21,22,23]) tables.flight_segment_passengers.push({segment_id:id(830),member_id:id(n)});
  for (const [index, name] of ['合成旅館甲','合成旅館乙'].entries()) {
    const stayId=id(840+index);
    tables.lodging_stays.push({id:stayId,trip_id:trip.id,version:1,name,address:'合成街',check_in_local:`2027-01-${16+index*2}T15:00`,check_out_local:`2027-01-${18+index*2}T11:00`,tz:'Asia/Seoul',breakfast:false,currency:'KRW',total_price_minor:100000});
    for(const n of [21,22,23]) tables.lodging_stay_members.push({stay_id:stayId,member_id:id(n)});
  }
  tables.wallet_items.push({id:id(850),trip_id:trip.id,title:'合成展館入場券',category:'ticket',created_by:id(21),version:1,use_local:'2027-01-16T14:00',tz:'Asia/Seoul',reservation_status:'reserved',payment_status:'paid',ticket_status:'received'});
  tables.wallet_item_holders.push({wallet_item_id:id(850),member_id:id(21)});
  tables.trip_expenses = ['KRW','TWD'].map((currency,index)=>({id:id(860+index),trip_id:trip.id,item_name:index?'合成台幣車資':'合成韓元午餐',amount:index?500:12000,amount_minor:index?'50000':'12000',currency,payer:'合成甲',participants:['合成甲','合成乙'],split_type:'equal',split_details:null,is_transfer:false,fx_rate_to_base:null,fx_source:'none',fx_recorded_at:null,kind:'actual',category:'other',custom_label:'',created_at:'2027-01-16T04:00:00Z'}));
  tables.trip_fx_rates=[]; tables.trip_category_budgets=[];
}
export async function installDemoSession(page: Page, context: BrowserContext, baseURL: string, initialActor: Actor = 'alpha') {
  const mock = await installMockBackend({page,context,baseURL,phase1:true,member:actors[initialActor],projectName:'travel-desktop'});
  seedKorea(mock.tables);
  let actor = initialActor;
  await context.exposeBinding('__demoSwitchAccount', async ({page: source}, value: string) => {
    if (source !== page || !Object.hasOwn(actors,value)) throw new Error('Unknown demo account');
    actor=value as Actor;
    await mock.changeSession(actors[actor]);
    await page.evaluate(value => sessionStorage.setItem('demo-actor',value),actor);
    await page.goto(baseURL+'/');
  });
  await context.addInitScript(({banner, initialActor}) => {
    const mount = () => {
      if (!document.body || document.getElementById('demo-simulation')) return;
      const host=document.createElement('aside');host.id='demo-simulation';host.setAttribute('aria-label','模擬模式');
      host.style.cssText='position:fixed;inset:0 0 auto;z-index:2147483647;background:var(--color-bg-page,#fff);color:var(--color-ink,#172554);border-bottom:3px solid #f59e0b;padding:8px 12px;font: bold 13px/1.5 sans-serif;box-shadow:0 2px 8px #0003';
      // Reserve banner space for the existing fixed navigation and tall dialogs too.
      const style=document.createElement('style');
      const updateSpacing = () => {
        // Only change our own stylesheet: html/body attributes must match the server at hydration.
        style.textContent=`:root{--demo-banner-height:${host.offsetHeight+8}px}body{padding-top:var(--demo-banner-height)}.modal-overlay,.confirm-overlay,.fixed.inset-y-0,.fixed.top-0,.sticky.top-0{top:var(--demo-banner-height)!important}.modal-content{max-height:calc(100dvh - var(--demo-banner-height) - 2rem)!important}`;
      };
      host.append(style);
      const text=document.createElement('div');text.textContent=banner;host.append(text);
      const label=document.createElement('label');label.textContent='合成帳號：';
      const select=document.createElement('select');select.setAttribute('aria-label','切換合成帳號');
      for(const [value,name] of [['alpha','甲（主辦人）'],['beta','乙（跨組同行）'],['guest','單次旅伴'],['outsider','圈外人']]) { const option=document.createElement('option');option.value=value;option.textContent=name;select.append(option); }
      select.value=sessionStorage.getItem('demo-actor')??initialActor;
      select.style.cssText='background:inherit;color:inherit;border:1px solid #999;border-radius:6px;padding:3px';
      select.onchange=()=>{select.disabled=true; (window as unknown as {__demoSwitchAccount:(value:string)=>Promise<void>}).__demoSwitchAccount(select.value).catch(()=>{select.disabled=false;});};
      label.append(select);host.append(label);document.body.append(host);
      updateSpacing();
      const resize=new ResizeObserver(updateSpacing);resize.observe(host);
    };
    new MutationObserver(mount).observe(document,{childList:true,subtree:true});mount();
  },{banner,initialActor});
  return {...mock, currentActor:()=>actor};
}
