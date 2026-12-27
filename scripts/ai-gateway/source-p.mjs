/** Coordinator only. Never loaded by mock. Mutations are synthetic fixture controls,
 * not exposed tools. Reads use real synthetic Auth + caller RLS via verified session adapter. */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { loadReal, authReady } from '../ai-ops/real.mjs';
import { perfTarget } from '../local/perf-sql.mjs';
import { sql } from '../local/common.mjs';
import { createClient } from '@supabase/supabase-js';
import { resumeActor } from '../import/real-fixture.mjs';
import { requireMember } from '../../lib/serverAuth.ts';
import { createRequestContext } from '../../lib/server/context.ts';
import { SupabaseReadPort } from '../../lib/ai-ops/port.ts';
import { executeRead } from '../../lib/ai-ops/service.ts';
import { refusal } from './auth.mjs';
import { literal as q } from '../local/verify-support.mjs';
export async function pSource() {
 const target=perfTarget();await authReady(target);const f=loadReal(target);
 assert.equal(target.API_URL,'http://127.0.0.1:55621');
 const actor=await resumeActor(target,f.actors[1]);
 const client=createClient(target.API_URL,target.ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:`Bearer ${actor.session.access_token}`},fetch:(url,options)=>{
  const destination=new URL(url instanceof Request?url.url:String(url));
  if(destination.origin!==target.API_URL) throw new Error('TEST_P_ONLY');
  return fetch(url,{...options,redirect:'error'});
 }}});
 const read=async input=>{
  try {
   const req=new Request('http://internal.invalid',{headers:{authorization:`Bearer ${actor.session.access_token}`}});
   const verified=await requireMember(req,()=>client);
   if(verified.userId!==f.actors[1].user || verified.memberId!==f.actors[1].member) return refusal('INVALID_SESSION',401);
   const ctx=await createRequestContext(req,{authenticate:async()=>verified});
   return executeRead(ctx,new SupabaseReadPort(client),input);
  } catch {return refusal('INVALID_SESSION',401);}
 };
 const before=await read({operation:'get_itinerary',tripId:f.trip,day:2});
 assert.equal(before.ok,true,'TEST_MEMBER_SESSION_REQUIRED');
 const original=JSON.parse(sql(target.DB_URL,`select jsonb_build_object('name',(select name from trips where id=${q(f.trip)}),'day',(select day from trip_itinerary where id=${q(f.items[2])}),'participant',(select to_jsonb(p) from trip_participants p where trip_id=${q(f.trip)} and member_id=${q(f.actors[1].member)}));`,{readonly:true}));
 assert.equal(original.name,'合成韓國行');assert.equal(original.day,2);assert.ok(original.participant);
 assert.equal(original.participant.trip_id,f.trip);assert.equal(original.participant.member_id,f.actors[1].member);
 const code=randomBytes(3).toString('hex');
 sql(target.DB_URL,`begin;update trips set name=${q(`合成韓國行 ${code}`)} where id=${q(f.trip)};update trip_itinerary set day=3 where id=${q(f.items[2])} and trip_id=${q(f.trip)} and plan_id=${q(f.draft)};commit;`);
 return {
  mode:'p',code,tripId:f.trip,
  read,
  rename:async()=>{sql(target.DB_URL,`update trips set name=${q(`合成韓國行 ${code} 已改名`)} where id=${q(f.trip)};`);},
  removeAccess:async()=>{sql(target.DB_URL,`delete from trip_participants where trip_id=${q(f.trip)} and member_id=${q(f.actors[1].member)};`);},
  close:async()=>{sql(target.DB_URL,`begin;update trips set name=${q(original.name)} where id=${q(f.trip)};update trip_itinerary set day=${Number(original.day)} where id=${q(f.items[2])};insert into trip_participants select * from jsonb_populate_record(null::trip_participants,${q(JSON.stringify(original.participant))}::jsonb) on conflict do nothing;commit;`);},
 };
}
