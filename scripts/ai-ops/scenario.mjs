/** Synthetic SQL fixture, called only after p target guards or in-memory bootstrap. */
import { randomUUID } from 'node:crypto';
const q = v => "'" + String(v).replaceAll("'", "''") + "'";
export function scenarioIds(f) {
 return { trip: f.trip, group: f.group, actors: f.actors, secondTrip: randomUUID(), official: randomUUID(), draft: randomUUID(), crossDraft: randomUUID(), candidates: [randomUUID(), randomUUID(), randomUUID()].sort(), items: [randomUUID(), randomUUID(), randomUUID(), randomUUID()], batch: randomUUID() };
}
export function scenarioSql(f) {
 const [a,b,c,,revoked] = f.actors;
 return `begin;
 update trips set name='合成韓國行',visibility='limited',organizer_member_id=${q(a.member)},start_date='2035-01-16',end_date='2035-01-20',start_timezone='Asia/Seoul',end_timezone='Asia/Seoul',manual_lifecycle='planning' where id=${q(f.trip)};
 insert into group_members(group_id,member_id,role) values(${q(f.group)},${q(c.member)},'member') on conflict do nothing;
 insert into trip_participants(trip_id,member_id,kind) values(${q(f.trip)},${q(revoked.member)},'cross_group') on conflict do nothing;
 insert into trips(id,name,group_id,organizer_member_id,visibility,start_date,end_date,start_timezone,end_timezone,manual_lifecycle) values(${q(f.secondTrip)},'合成第二旅程',${q(f.group)},${q(a.member)},'private','2035-01-16','2035-01-20','Asia/Seoul','Asia/Seoul','planning');
 insert into trip_plans(id,trip_id,name) values(${q(f.official)},${q(f.trip)},'正式方案'),(${q(f.draft)},${q(f.trip)},'雨天草案'),(${q(f.crossDraft)},${q(f.secondTrip)},'跨旅程草案');
 update trips set active_plan_id=${q(f.official)} where id=${q(f.trip)};
 ${f.candidates.map((id,n) => `insert into trip_bucket_list(id,trip_id,title,category,note,import_data) values(${q(id)},${q(f.trip)},${q(['合成景福宮','合成市場','合成咖啡'][n])},${q(n===2?'cafe':'attraction')},'PRIVATE_NOTE_SENTINEL','{"raw_text":"PRIVATE_SOURCE_SENTINEL"}');`).join('\n')}
 insert into trip_itinerary(id,trip_id,plan_id,day,location,start_time,end_time,item_type,note) values
 (${q(f.items[0])},${q(f.trip)},${q(f.official)},2,'合成景福宮','09:00','11:00','activity','PRIVATE_NOTE_SENTINEL'),
 (${q(f.items[1])},${q(f.trip)},${q(f.official)},2,'合成市場',null,null,'activity','PRIVATE_NOTE_SENTINEL'),
 (${q(f.items[2])},${q(f.trip)},${q(f.draft)},2,'合成室內館','10:00',null,'activity','PRIVATE_NOTE_SENTINEL'),
 (${q(f.items[3])},${q(f.trip)},null,2,'PRIVATE_TICKET_SENTINEL',null,null,'ticket','PRIVATE_TICKET_SENTINEL');
 insert into candidate_private_notes(trip_id,candidate_id,member_id,note,source_url) values(${q(f.trip)},${q(f.candidates[0])},${q(b.member)},'PRIVATE_NOTE_SENTINEL','https://example.test/PRIVATE_SOURCE_SENTINEL');
 insert into candidate_votes(trip_id,candidate_id,member_id,preference) values(${q(f.trip)},${q(f.candidates[0])},${q(a.member)},3),(${q(f.trip)},${q(f.candidates[0])},${q(b.member)},0),(${q(f.trip)},${q(f.candidates[0])},${q(revoked.member)},-3);
 delete from trip_participants where trip_id=${q(f.trip)} and member_id=${q(revoked.member)};
 insert into trip_journals(trip_id,day,content) values(${q(f.trip)},2,'PRIVATE_DIARY_SENTINEL');
 insert into import_sources(trip_id,batch_id,client_ref,target_id,author,source) values(${q(f.trip)},${q(f.batch)},'private-source',${q(f.candidates[0])},${q(b.user)},'{"visibility":"personal","raw_text":"PRIVATE_SOURCE_SENTINEL"}');
 insert into app_preferences.trip_values(trip_id,member_id,values,shared_values) values(${q(f.trip)},${q(b.member)},'{"food":"UNCONSENTED_SENTINEL"}','{}');
 commit;`;
}
/** Includes receipts/previews even though this feature must never create either. Array order stays significant. */
export function snapshotSql(f) {
 const trips = [f.trip, f.secondTrip].map(q).join(',');
 const tables = ['trips','trip_participants','trip_bucket_list','candidate_votes','candidate_private_notes','trip_itinerary','trip_plans','trip_journals','import_sources','app_preferences.trip_values','app_import.batches','app_import.previews'];
 return `select jsonb_build_object(${tables.map(t => `${q(t)},(select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),'[]') from ${t} r where ${t==='trips'?'id':t.startsWith('app_import.')?'trip':'trip_id'} in (${trips}))`).join(',')}) as snapshot;`;
}
