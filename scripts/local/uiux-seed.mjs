import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { transactionBody, isPrefix } from './local-upgrade.mjs';
import { instance, sql, request, root } from './common.mjs';
import { literal as q, login, rpc } from './verify-support.mjs';
import { writeCredentials, readCredentials } from './seed-data.mjs';
export const uid = n => `10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const tripA=uid(40),tripB=uid(41),group=uid(10);
const directory=instance('u').directory;
const tags=['owner','mate-a','mate-b','spectator'];
const nicknames=['合成旅主','合成旅伴甲','合成旅伴乙','合成旁觀者'];
export async function accounts(s) {
  let credentials;
  if(existsSync(join(directory,'credentials.local.txt')))credentials=readCredentials('u',directory);
  else {
    credentials={layer:'u',password:randomBytes(24).toString('base64url'),accounts:tags.map(t=>`uiux-${t}@example.test`)};
    writeCredentials(directory,credentials);
  }
  const r=await request(s.API_URL,'/auth/v1/admin/users?page=1&per_page=1000',s.SERVICE_ROLE_KEY);
  assert.ok(r.ok);const existing=(await r.json()).users;
  const actors=[];
  for(const [i,email] of credentials.accounts.entries()) {
    let user=existing.find(u=>u.email===email);
    if(!user) {
      const created=await request(s.API_URL,'/auth/v1/admin/users',s.SERVICE_ROLE_KEY,{method:'POST',body:{email,password:credentials.password,email_confirm:true,user_metadata:{synthetic:true}}});
      assert.ok(created.ok);user=await created.json();
    }
    const member=uid(20+i);
    sql(s.DB_URL,`insert into trip_members(id,nickname,user_id,email,status,platform_role) values(${q(member)},${q(nicknames[i])},${q(user.id)},${q(email)},'active',${q(i===0?'owner':'member')}) on conflict(id) do update set nickname=excluded.nickname,user_id=excluded.user_id,email=excluded.email,status='active';`);
    actors.push({user:user.id,member,email,session:await login(s,email,credentials.password)});
  }
  return actors;
}
export function uiuxProductionPlan() {
  const manifest=JSON.parse(readFileSync(join(root,'supabase/production/manifest.json'),'utf8'));
  const steps=manifest.steps.filter(step=>step.path.startsWith('supabase/production/ai/') && /^0[1-9]_/.test(step.id));
  assert.deepEqual(steps.map(step=>step.id.slice(0,2)),['01','02','03','04','05','06','07','08','09']);
  for(const step of steps)assert.equal(createHash('sha256').update(readFileSync(join(root,step.path))).digest('hex'),step.sha256,'UIUX_SQL_DRIFT');
  return steps.map(({path,sha256})=>({path,sha256}));
}
export async function installUiux(s) {
  assert.equal(s.API_URL,instance('u').api);
  const target=uiuxProductionPlan();
  const state=sql(s.DB_URL,"select value from app_local.installation where key='uiux-production'",{readonly:true}).trim();
  if(state && state!=='complete')throw new Error('LOCAL_UIUX_PARTIAL_INSTALL');
  let previous=[],storedPlan=null;
  if(state==='complete') {
    const stored=sql(s.DB_URL,"select value from app_local.installation where key='uiux-production-plan'",{readonly:true}).trim();
    // Existing u installations completed exactly 01..08 before this receipt existed.
    storedPlan=stored || null;
    previous=stored?JSON.parse(stored):target.slice(0,8);
    assert.ok(isPrefix(previous,target),'LOCAL_UIUX_PLAN_DRIFT');
  } else {
    sql(s.DB_URL,"update app_import.state set enabled=false;insert into app_local.installation values('uiux-production','started')");
    const [owner]=await accounts(s);
    sql(s.DB_URL,`begin;select set_config('app_upgrade.owner_user_id',${q(owner.user)},true);${readFileSync(join(root,'supabase/production/legacy_bridge.sql'),'utf8')}commit;`);
  }
  for(const file of target.slice(previous.length)) {
    // Same transaction-body/advisory-lock/receipt pattern as local-upgrade, with
    // a separate production plan because u's base installation plan is unchanged.
    sql(s.DB_URL,`begin;
      select pg_catalog.pg_advisory_xact_lock(19482612,4);
      do $upgrade$ begin
        if (select value from app_local.installation where key='uiux-production-plan' for update) is distinct from ${storedPlan===null?'null':q(storedPlan)} then raise exception 'LOCAL_UIUX_CONCURRENT_UPGRADE'; end if;
      end $upgrade$;
      ${transactionBody(readFileSync(join(root,file.path),'utf8'))}
      insert into app_local.installation values('uiux-production-plan',${q(JSON.stringify([...previous,file]))}) on conflict(key) do update set value=excluded.value;
      notify pgrst,'reload schema';commit;`);
    previous=[...previous,file];storedPlan=JSON.stringify(previous);
    assert.equal(sql(s.DB_URL,'select enabled from app_import.state',{readonly:true}).trim(),'f');
    console.log('PASS UIUX_INSTALL '+file.path.split('/').at(-1));
  }
  sql(s.DB_URL,"update app_local.installation set value='complete' where key='uiux-production'");
}
export async function seedUiux(s) {
  assert.equal(s.API_URL,instance('u').api);
  const actors=await accounts(s),[owner,a,b,spectator]=actors;
  // Deletes only descendants of the two exact fixture trips. FK ordering is discovered
  // in bounded passes; no schema, policy, global truncate or Auth data is reset.
  sql(s.DB_URL,`begin;
    update trips set active_plan_id=null where id in (${q(tripA)},${q(tripB)});
    delete from invitation_receipts where invitation_id in (select id from invitations where trip_id in (${q(tripA)},${q(tripB)}));
    delete from invite_applications where invitation_id in (select id from invitations where trip_id in (${q(tripA)},${q(tripB)}));
    do $reset$ declare r record; n int; begin
      for n in 1..12 loop
        for r in select c.table_schema,c.table_name from information_schema.columns c join information_schema.tables t using(table_schema,table_name)
          where c.column_name='trip_id' and c.data_type='uuid' and c.table_schema in ('public','app_mates','ai_unified','ai_connect') and t.table_type='BASE TABLE' loop
          begin execute format('delete from %I.%I where trip_id in (%L::uuid,%L::uuid)',r.table_schema,r.table_name,${q(tripA)},${q(tripB)}); exception when foreign_key_violation then null; end;
        end loop;
      end loop;
    end $reset$;
    delete from trips where id in (${q(tripA)},${q(tripB)});
    insert into groups(id,name) values(${q(group)},'合成體驗旅遊群組') on conflict(id) do update set name=excluded.name;
    ${actors.map((x,i)=>`insert into group_members(group_id,member_id,role) values(${q(group)},${q(x.member)},${q(i===0?'admin':'member')}) on conflict(group_id,member_id) do update set role=excluded.role;`).join('\n')}
    insert into trips(id,name,group_id,organizer_member_id,start_date,end_date,start_timezone,end_timezone,visibility) values
      (${q(tripA)},'合成首爾行（出發前）',${q(group)},${q(owner.member)},'2035-01-16','2035-01-20','Asia/Seoul','Asia/Seoul','limited'),
      (${q(tripB)},'合成釜山行（旅途中 Day 2）',${q(group)},${q(owner.member)},'2035-01-09','2035-01-13','Asia/Seoul','Asia/Seoul','limited');
    ${[tripA,tripB].flatMap(t=>[owner,a,b].map(x=>`insert into trip_participants(trip_id,member_id,kind) values(${q(t)},${q(x.member)},'group_member') on conflict do nothing;`)).join('\n')}
    -- The same pre-08 historical-source fixture path as unified-demo: no shared rows.
    alter table flight_segments disable trigger user;alter table lodging_stays disable trigger user;
    insert into flight_segments(id,trip_id,flight_no,dep_airport,arr_airport,dep_local,arr_local,dep_tz,arr_tz,created_by) values
      (${q(uid(101))},${q(tripA)},'ZZ101','TPE','ICN','2035-01-16 09:00','2035-01-16 12:00','Asia/Taipei','Asia/Seoul',${q(owner.member)}),
      (${q(uid(102))},${q(tripA)},'ZZ202','ICN','TPE','2035-01-20 18:00','2035-01-20 19:30','Asia/Seoul','Asia/Taipei',${q(owner.member)});
    insert into lodging_stays(id,trip_id,name,check_in_local,check_out_local,tz,map_url) values
      (${q(uid(103))},${q(tripA)},'合成首爾旅店','2035-01-16 15:00','2035-01-20 11:00','Asia/Seoul','https://www.booking.com/hotel/kr/lotte-seoul.html');
    alter table flight_segments enable trigger user;alter table lodging_stays enable trigger user;
    select set_config('request.jwt.claims',${q(JSON.stringify({sub:owner.user,role:'authenticated'}))},true);
    insert into flight_segments(id,trip_id,flight_no,dep_airport,arr_airport,dep_local,arr_local,dep_tz,arr_tz,created_by) values
      (${q(uid(111))},${q(tripB)},'ZZ301','TPE','PUS','2035-01-09 09:00','2035-01-09 12:00','Asia/Taipei','Asia/Seoul',${q(owner.member)}),
      (${q(uid(112))},${q(tripB)},'ZZ302','PUS','TPE','2035-01-13 18:00','2035-01-13 19:30','Asia/Seoul','Asia/Taipei',${q(owner.member)});
    insert into lodging_stays(id,trip_id,name,address,check_in_local,check_out_local,tz,map_url) values
      (${q(uid(113))},${q(tripB)},'合成釜山海景旅店','合成海岸路 10 號','2035-01-09 15:00','2035-01-13 11:00','Asia/Seoul','https://www.booking.com/hotel/kr/lotte-busan.html');
    -- Stable fixture card IDs keep baseline/retest card order and scroll costs comparable.
    do $cards$ declare r record; target uuid; begin
      for r in select id,kind,source_id from app_mates.items where trip_id=${q(tripB)} loop
        target:=case r.source_id when ${q(uid(111))}::uuid then ${q(uid(201))}::uuid when ${q(uid(112))}::uuid then ${q(uid(202))}::uuid else ${q(uid(203))}::uuid end;
        update app_mates.history set entity_id=target,after_data=jsonb_set(after_data,'{id}',to_jsonb(target)) where entity_id=r.id and trip_id=${q(tripB)};
        update app_mates.items set id=target where id=r.id;
      end loop;
    end $cards$;
    update app_mates.items set assignee=${q(a.member)},status='booked' where trip_id=${q(tripB)} and kind='lodging';
    update app_mates.items set assignee=${q(owner.member)} where trip_id=${q(tripB)} and summary->>'name'='ZZ301';
    insert into lodging_stay_members(stay_id,member_id) select id,${q(owner.member)} from lodging_stays where trip_id=${q(tripB)};
    insert into flight_segment_passengers(segment_id,member_id) select id,${q(owner.member)} from flight_segments where trip_id in (${q(tripA)},${q(tripB)});
    insert into trip_plans(id,trip_id,name) values(${q(uid(80))},${q(tripB)},'合成正式方案');
    update trips set active_plan_id=${q(uid(80))} where id=${q(tripB)};
    insert into wallet_items(id,trip_id,category,title,use_local,tz,created_by,reservation_status,ticket_status) values(${q(uid(70))},${q(tripB)},'ticket','合成海岸展覽門票','2035-01-10 11:00','Asia/Seoul',${q(owner.member)},'reserved','received');
    insert into wallet_item_holders(wallet_item_id,member_id) values(${q(uid(70))},${q(owner.member)});
    insert into trip_itinerary(trip_id,day,start_time,end_time,location,item_type,transport_type,lat,lng) values
      (${q(tripA)},1,'14:00','15:00','合成首爾公園散步','activity','步行',37.57,126.98),
      (${q(tripB)},1,'14:00','15:00','合成釜山港散步','activity','步行',35.10,129.04),
      (${q(tripB)},2,'11:00','12:00','合成海岸第一站','activity','步行',35.16,129.16),
      (${q(tripB)},2,'13:00','14:00','合成市場午餐','activity','步行',35.10,129.03),
      (${q(tripB)},3,'10:00','12:00','合成文化村','activity','大眾運輸',35.09,129.01);
    insert into trip_expenses(trip_id,item_name,amount,payer,participants,split_type,is_transfer) values
      (${q(tripB)},'合成午餐',900,'合成旅主',array['合成旅主','合成旅伴甲','合成旅伴乙'],'equal',false),
      (${q(tripB)},'合成交通',300,'合成旅伴甲',array['合成旅主','合成旅伴甲','合成旅伴乙'],'equal',false);
    insert into trip_bucket_list(id,created_at,trip_id,category,title,note,intent,lat,lng) values
      (${q(uid(120))},'2035-01-01T00:00:00Z',${q(tripB)},'attraction','合成海岸觀景台','可投票與排入日期','discuss',35.16,129.17),
      (${q(uid(121))},'2035-01-01T00:00:01Z',${q(tripB)},'restaurant','合成晚餐候選','合成餐點','discuss',35.10,129.03);
    insert into trip_journals(trip_id,day,content) values(${q(tripB)},1,'合成日記：抵達港邊，準備明日散步。');
    insert into trip_memos(trip_id,content,type,sort_order) values(${q(tripB)},'合成提醒：集合時帶水','text',0);
    update app_import.state set enabled=false;
    commit;`);
  // Actual App preview contract; no tidy mutation here. Leave three pending for experience.
  const preview=await rpc(s,owner,'app_mates_tidy_preview',{p_trip:tripA});
  assert.equal(preview.status,200);assert.equal((await preview.json()).length,3);
  assert.equal(sql(s.DB_URL,`select count(*) from app_mates.items where trip_id=${q(tripA)}`,{readonly:true}).trim(),'0');
  assert.equal(sql(s.DB_URL,`select count(*) from app_mates.items where trip_id=${q(tripB)}`,{readonly:true}).trim(),'3');
  const denied=await rpc(s,spectator,'app_mates_read',{p_trip:tripB});assert.notEqual(denied.status,200);
  writeFileSync(join(directory,'seed-complete.json'),JSON.stringify({tripA,tripB,group,today:'2035-01-10'}),{mode:0o600});
  console.log('PASS UIUX_SEED A=3_pending/0_shared B=3_shared spectator=denied Import=disabled');
}
