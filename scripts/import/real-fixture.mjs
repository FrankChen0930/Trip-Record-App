/** Synthetic p fixtures only. No stored passwords/tokens; never trial accounts. */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { instance, root, sql, request } from '../local/common.mjs';
import { fixture, literal as q, login } from '../local/verify-support.mjs';
import { perfTarget } from '../local/perf-sql.mjs';
export const sizes = [5,15,50,200];
export const reply = () => readFileSync(join(root,'tests/fixtures/phase4a1/reply1.txt'),'utf8');
export const seedFile = () => join(instance('p').directory,'perf-seed.json');
export async function candidateFixture(s,size) {
 assert.ok(sizes.includes(size) || size===0,'LOCAL_PERF_SIZE');
 const f=await fixture(s,'p');
 sql(s.DB_URL,`update trips set name='合成效能 ${size}',base_currency='KRW',start_date='2035-01-16',end_date='2035-01-20' where id=${q(f.trip)};
  insert into trip_bucket_list(trip_id,title,category,price,price_currency,place_id)
  select ${q(f.trip)},'合成既有候選 '||n,'attraction',case when n%5=0 then 0 else n*10 end,
   case when n%4=0 then null when n%4=1 then 'KRW' when n%4=2 then 'JPY' else 'TWD' end,'synthetic-'||n from generate_series(1,${size}) n;`);
 return f;
}
export function clearPreviews(s,trip,actor) {
 if(s.API_URL!=='http://127.0.0.1:55621') throw new Error('LOCAL_PERF_SEED_TARGET');
 sql(s.DB_URL,`delete from app_import.previews where trip=${q(trip)} and actor=${q(actor.user)};`);
}
export function dataSnapshot(s,trip) {
 return JSON.parse(sql(s.DB_URL,`select jsonb_build_object(
 'trip',(select to_jsonb(t) from trips t where id=${q(trip)}),
 'candidates',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from trip_bucket_list t where trip_id=${q(trip)}),
 'votes',(select coalesce(jsonb_agg(to_jsonb(t) order by candidate_id,member_id),'[]') from candidate_votes t where trip_id=${q(trip)}),
 'memos',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from trip_memos t where trip_id=${q(trip)}),
 'plans',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from trip_plans t where trip_id=${q(trip)}),
 'itinerary',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from trip_itinerary t where trip_id=${q(trip)}));`,{readonly:true}));
}
export async function seedPerf() {
 const s=perfTarget();
 if(existsSync(seedFile())) throw new Error('LOCAL_PERF_SEED_EXISTS');
 const fixtures=[];
 for(const size of sizes) {
  const f=await candidateFixture(s,size);
  const publicActor=a=>({user:a.user,member:a.member,email:a.email});
  fixtures.push({size,trip:f.trip,group:f.group,owner:publicActor(f.owner),member:publicActor(f.member),baseline:dataSnapshot(s,f.trip)});
 }
 writeFileSync(seedFile(),JSON.stringify({schema:1,api:s.API_URL,duplicateRatio:0,fixtures},null,2)+'\n',{mode:0o600,flag:'wx'});
 console.log('PASS LOCAL_PERF_SEED sizes=5,15,50,200 existing_overlap=0% synthetic_only=true');
}
export function loadSeed(s) {
 const seed=JSON.parse(readFileSync(seedFile(),'utf8'));
 for(const f of seed.fixtures??[]) {
  for(const id of [f.trip,f.group,f.owner?.user,f.owner?.member,f.member?.user,f.member?.member]) if(!/^[0-9a-f-]{36}$/.test(id??'')) throw new Error('LOCAL_PERF_SEED_ID');
 }
 if(seed.duplicateRatio!==0 || JSON.stringify(seed.fixtures?.map(f=>f.size))!==JSON.stringify(sizes) || seed.schema!==1 || seed.api!==s.API_URL || s.API_URL!=='http://127.0.0.1:55621' || seed.fixtures?.length!==4) throw new Error('LOCAL_PERF_SEED_TARGET');
 return seed;
}
export async function resumeActor(s,a) {
 assert.match(a.user,/^[0-9a-f-]{36}$/);assert.match(a.email,/^local-[a-z0-9-]+@example\.test$/);
 const user=await request(s.API_URL,`/auth/v1/admin/users/${a.user}`,s.SERVICE_ROLE_KEY);
 assert.ok(user.ok);const body=await user.json();assert.equal(body.email,a.email);assert.equal(body.user_metadata.synthetic,true);
 const password=randomBytes(24).toString('base64url');
 const reset=await request(s.API_URL,`/auth/v1/admin/users/${a.user}`,s.SERVICE_ROLE_KEY,{method:'PUT',body:{password}});assert.ok(reset.ok);
 return {...a,session:await login(s,a.email,password)};
}
