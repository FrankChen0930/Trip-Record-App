/** Coordinator-run disposable p tooling. This module is never loaded in mock mode. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { perfTarget } from '../local/perf-sql.mjs';
import { instance, request, sql } from '../local/common.mjs';
import { fixture, literal as q } from '../local/verify-support.mjs';
import { resumeActor } from '../import/real-fixture.mjs';
import { scenarioIds, scenarioSql, scenarioExtraSql, snapshotSql } from './scenario.mjs';
import { sessionRead } from './session.ts';
import { namedRoles } from './args.mjs';
const seedPath=()=>join(instance('p').directory,'ai-ops-seed.json');
export function exactApi(s) { if(s.API_URL!=='http://127.0.0.1:55621') throw new Error('AI_OPS_P_API_ONLY'); }
export async function authReady(s) {
 exactApi(s);
 const deadline=Date.now()+30000;
 while(Date.now()<deadline) {
  try { const r=await request(s.API_URL,'/auth/v1/health',s.ANON_KEY);if(r.ok) return; } catch { /* bounded readiness retry */ }
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 throw new Error('AI_OPS_AUTH_NOT_READY');
}
export async function seedReal() {
 const s=perfTarget(); exactApi(s); await authReady(s);
 if(existsSync(seedPath())) throw new Error('AI_OPS_SEED_EXISTS');
 const base=await fixture(s,'p');
 for(const role of ['summary','uninvited','revoked']) await base.actor(`ai-${role}`);
 const f=scenarioIds(base);
 sql(s.DB_URL,scenarioSql(f));
 const safe={...f,actors:f.actors.map(a=>({user:a.user,member:a.member,email:a.email}))};
 writeFileSync(seedPath(),JSON.stringify({schema:1,api:s.API_URL,fixture:safe})+'\n',{mode:0o600,flag:'wx'});
 return safe;
}
export function loadReal(s) {
 exactApi(s);
 const seed=JSON.parse(readFileSync(seedPath(),'utf8'));
 assert.equal(seed.schema,1); assert.equal(seed.api,s.API_URL);
 const f=seed.fixture;
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
 for(const v of [f.trip,f.group,f.secondTrip,f.official,f.draft,f.crossDraft,f.batch,...f.candidates,...f.items,...f.actors.flatMap(a=>[a.user,a.member])]) assert.match(v,uuid);
 assert.equal(f.actors.length,5);assert.equal(f.candidates.length,3);assert.equal(f.items.length,4);
 for(const a of f.actors) assert.match(a.email,/^local-[a-z0-9-]+@example\.test$/);
 // Stored manifest is just an index; prove rows still belong to this synthetic fixture.
 const actual=JSON.parse(sql(s.DB_URL,`select jsonb_build_object('trip',(select name from trips where id=${q(f.trip)} and group_id=${q(f.group)}),'second',(select name from trips where id=${q(f.secondTrip)} and group_id=${q(f.group)}));`,{readonly:true}));
 assert.equal(actual.trip,'合成韓國行');assert.equal(actual.second,'合成第二旅程');
 return f;
}
export async function realRunner() {
 const s=perfTarget(); exactApi(s); await authReady(s);
 const f=loadReal(s),sessions=new Map();
 const clientFor=async role=>{
  if(!namedRoles.includes(role)) throw new Error('AI_OPS_NAMED_ROLE_ONLY');
  if(!sessions.has(role)) {
   const a=await resumeActor(s,f.actors[namedRoles.indexOf(role)]);
   const client=createClient(s.API_URL,s.ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:`Bearer ${a.session.access_token}`},fetch:(url,options)=>{
    // Reject redirects and any accidental destination change before sending the JWT.
    const target=new URL(url instanceof Request?url.url:String(url));
    if(target.origin!==s.API_URL || !target.pathname.startsWith('/')) throw new Error('AI_OPS_P_API_ONLY');
    return fetch(url,{...options,redirect:'error'});
   }}});
   sessions.set(role,{client,token:a.session.access_token});
  }
  return sessions.get(role);
 };
 return { fixture:f, session:clientFor, read:async(role,input,channel='human')=>{const a=await clientFor(role);return sessionRead(a.client,a.token,input,channel);}, snapshot:async()=>JSON.parse(sql(s.DB_URL,snapshotSql(f),{readonly:true})),
  setMemberStatus:status=>{assert.ok(['active','suspended'].includes(status));sql(s.DB_URL,`update trip_members set status=${q(status)} where id=${q(f.actors[1].member)};`);} };
}

/** Coordinator only: extend the already seeded current p. Repeats refuse atomically. */
export async function seedExtraReal() {
 const s=perfTarget(); exactApi(s); await authReady(s);
 const f=loadReal(s);
 sql(s.DB_URL,scenarioExtraSql(f));
}
