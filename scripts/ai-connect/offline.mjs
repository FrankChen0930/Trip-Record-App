/** TEST ONLY: synthetic session verification and local issuer. Never import from deployment. */
import { readFile } from 'node:fs/promises';
import { pgliteFixture, pgliteClient } from '../ai-ops/pglite.mjs';
import { baselineSQL } from './sql.mjs';
import { connectionResolver } from '../../lib/ai-connect/runtime.ts';
export const clientId='4c100000-0000-4000-8000-000000000001';
export const migration = new URL('../../supabase/phase4c1/20261228000300_read_connections.sql',import.meta.url);
export async function offlineFixture() {
 const f=await pgliteFixture({extras:false});
 const appBaseline=(await f.db.query(baselineSQL)).rows[0].jsonb_build_object;
 await f.db.exec(await readFile(migration,'utf8'));
 await f.db.query("insert into ai_connect.clients(id,name,enabled) values($1,'合成唯讀 client',true)",[clientId]);
 return { ...f, appBaseline, appClient: actor=>appClient(f.db,actor), resolver:()=>offlineResolver(f.db,f.fixture.actors) };
}
export function appClient(db,actor) {
 const base=pgliteClient(db,actor);
 return { ...base, rpc(fn,params={}) {
  if(!['ai_connect_consent','ai_connect_revoke'].includes(fn)) return base.rpc(fn,params);
  return (async()=>{
   await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role:'authenticated'})]);
   await db.exec('set role authenticated');
   try {
    const values=fn==='ai_connect_consent'?[params.p_client,params.p_trip,params.p_hash,params.p_expiry]:[params.p_grant];
    return {data:(await db.query(`select public.${fn}(${values.map((_,i)=>'$'+(i+1)).join(',')}) as value`,values)).rows[0].value,error:null};
   } catch(error) {return {data:null,error};}
   finally {await db.exec('reset role');}
  })();
 } };
}
export function offlineLookup(db) {
 return { async lookup(hash) {
  await db.exec('set role ai_connect_broker');
  try {
   return (await db.query(`select g.id,g.user_id,g.member_id,g.trip_ids,g.version
    from ai_connect.tokens t join ai_connect.grants g on g.id=t.grant_id
    join ai_connect.clients c on c.id=g.client_id where t.hash=$1 and t.expires_at>now()
    and g.expires_at>now() and g.revoked_at is null and c.enabled
    and g.operations=array['list_trips']::text[]`,[hash])).rows[0]??null;
  } finally {await db.exec('reset role');}
 } };
}
export function offlineResolver(db,actors) {
 // Only this test module issues these non-JWT identities. Not OAuth or real Auth.
 const issuer={async issue(user) {return `offline-${user}`;}};
 return connectionResolver(offlineLookup(db),issuer,jwt=>{
  const actor=actors.find(a=>jwt===`offline-${a.user}`);
  if(!actor) throw new Error('TEST_ACTOR_REQUIRED');
  return pgliteClient(db,actor);
 });
}
export function appRequest(actor) {
 return new Request('http://app.invalid/internal',{headers:{authorization:`Bearer offline-${actor.user}`}});
}
