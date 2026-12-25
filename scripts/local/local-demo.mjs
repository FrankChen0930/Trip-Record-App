// Owner trial data: one Korea trip owned by the documented demo accounts (layer C only).
// Create-once. An existing demo trip is never changed, reset or re-created.
import { entry, options, sql, status } from './common.mjs';
import { uuid } from './seed-data.mjs';
import { asActor, literal as q } from './verify-support.mjs';

export const demoTrip = uuid(50), demoGroup = uuid(51);
export const day = (start, n) => new Date(Date.parse(start + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const seoulToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
export function demo(o) {
  if (o.layer !== 'c') throw new Error('LOCAL_DEMO_LAYER_C_ONLY');
  const s = status('c'), t = q(demoTrip), admin = text => sql(s.DB_URL, text).trim();
  if (admin(`select count(*) from trips where id=${t};`) !== '0') { console.log('PASS LOCAL_DEMO_KEPT（已存在，未更動）'); return; }
  const member = n => { const [user, email] = admin(`select user_id||' '||email from trip_members where id='${uuid(n)}';`).split(' '); if (!email) throw new Error('LOCAL_DEMO_ACCOUNT'); return { member: uuid(n), user, email }; };
  const alpha = member(21), beta = member(22), guest = member(24), unbound = uuid(25);
  const start = seoulToday(), json = v => `${q(JSON.stringify(v))}::jsonb`, ids = (...m) => `array[${m.map(x => q(x)).join(',')}]::uuid[]`;
  const rpc = (actor, call) => JSON.parse(asActor(s, actor, `select to_jsonb(${call})`));
  try {
    // Circle and roster are fixture setup; every trip record below goes through the user's own permissions.
    admin(`begin; insert into groups(id,name) values(${q(demoGroup)},'合成韓國旅伴');
      insert into group_members(group_id,member_id,role) values(${q(demoGroup)},${q(alpha.member)},'admin'),(${q(demoGroup)},${q(beta.member)},'member'),(${q(demoGroup)},${q(unbound)},'member'); commit;`);
    asActor(s, alpha, `insert into trips(id,name,group_id,start_date,end_date) values(${t},'合成韓國行・試用',${q(demoGroup)},${q(start)},${q(day(start, 4))})`);
    admin(`update trips set base_currency='KRW' where id=${t};
      insert into trip_participants(trip_id,member_id,kind) values(${t},${q(beta.member)},'group_member'),(${t},${q(unbound)},'group_member'),(${t},${q(guest.member)},'one_off') on conflict do nothing;`);
    const pretrip = (actor, action, data) => rpc(actor, `app_pretrip_write(${t},${q(action)},${json(data)},(select version from trips where id=${t}))`).id;
    const planA = pretrip(alpha, 'create_plan', { name: '首爾慢遊' });
    const places = [['合成景福宮', 'attraction', 37.5796, 126.977, 3000], ['合成聖水咖啡', 'cafe', 37.5446, 127.0559, 8000], ['合成廣藏市場', 'restaurant', 37.5701, 126.9996, 15000], ['合成海雲台', 'attraction', 35.1587, 129.1604, 0], ['合成弘大購物', 'shopping', 37.5563, 126.9236, 50000]];
    const c = places.map(([title, category, lat, lng, price]) => pretrip(alpha, 'candidate', { title, category, lat, lng, price }));
    const planB = pretrip(alpha, 'create_plan', { name: '釜山看海' });
    for (const [actor, votes] of [[alpha, [3, 2, 2, 0]], [beta, [2, 3, -1, 3]], [guest, [0, 3]]]) votes.forEach((preference, i) => pretrip(actor, 'vote', { candidateId: c[i], preference }));
    for (const [i, d, time] of [[0, 1, '15:00'], [1, 1, '17:00'], [2, 2, '12:00']]) pretrip(alpha, 'place', { candidateId: c[i], planId: planA, day: d, time });
    for (const [i, d, time] of [[1, 1, '16:00'], [3, 3, '14:00']]) pretrip(alpha, 'place', { candidateId: c[i], planId: planB, day: d, time });
    const book = (actor, kind, data, ...m) => rpc(actor, `app_save_travel_booking(${q(kind)},null,null,${json({ trip_id: demoTrip, ...data })},${ids(...m)})`).id;
    const all = [alpha.member, beta.member, guest.member];
    const out = book(alpha, 'flight', { airline: '合成航空', flight_no: 'SY100', dep_airport: 'TPE', arr_airport: 'ICN', dep_local: `${start}T08:00`, dep_tz: 'Asia/Taipei', arr_local: `${start}T11:30`, arr_tz: 'Asia/Seoul' }, ...all);
    book(alpha, 'flight', { airline: '合成航空', flight_no: 'SY201', dep_airport: 'PUS', arr_airport: 'TPE', dep_local: `${day(start, 4)}T18:00`, dep_tz: 'Asia/Seoul', arr_local: `${day(start, 4)}T19:40`, arr_tz: 'Asia/Taipei' }, ...all);
    const hotel = book(alpha, 'stay', { name: '合成首爾旅店', address: '合成地址（勿導航）', check_in_local: `${start}T15:00`, check_out_local: `${day(start, 2)}T11:00`, tz: 'Asia/Seoul', breakfast: true, total_price_minor: 100000, currency: 'KRW' }, ...all);
    book(alpha, 'stay', { name: '合成釜山海景旅店', check_in_local: `${day(start, 2)}T16:00`, check_out_local: `${day(start, 4)}T11:00`, tz: 'Asia/Seoul', total_price_minor: 180000, currency: 'KRW' }, ...all);
    for (const actor of [alpha, beta]) book(actor, 'wallet', { category: 'flight', title: '去程登機證', use_local: `${start}T08:00`, tz: 'Asia/Taipei', ref_type: 'flight_segment', ref_id: out, reservation_status: 'reserved', payment_status: 'paid', ticket_status: 'received' }, actor.member);
    book(alpha, 'wallet', { category: 'ticket', title: '合成景福宮門票', use_local: `${start}T15:00`, tz: 'Asia/Seoul', reservation_status: 'reserved', payment_status: 'unpaid', ticket_status: 'not_received' }, alpha.member);
    // Left undecided on purpose: the owner can accept the 30,000 deposit and see 70,000 pending.
    asActor(s, alpha, `select app_record_booking_payment(gen_random_uuid(),${t},'lodging_stay',${q(hotel)},'deposit',30000,'KRW',100000,${q(alpha.member)},${ids(...all)})`);
    asActor(s, beta, `insert into trip_expenses(trip_id,item_name,amount,amount_minor,currency,payer,participants) values(${t},'機場快線',28500,28500,'KRW',${q(beta.member)},array[${all.map(q).join(',')}])`);
    asActor(s, alpha, `insert into trip_memos(trip_id,member_id,title,content,type,is_checked) values(${t},${q(alpha.member)},'出發前提醒','護照、轉接頭、T-money（合成資料）','text',false)`);
    console.log(`PASS LOCAL_DEMO_CREATED trip=${demoTrip}`);
  } catch (error) {
    console.error('FAIL LOCAL_DEMO：建立中斷，可能留有部分試用資料；未自動清除。');
    throw error;
  }
}
entry({ url: import.meta.url, run: () => demo(options()) });
