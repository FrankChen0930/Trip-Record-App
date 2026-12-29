/** Offline only; this adapter simulates PostgREST transport, while real RLS/RPCs run in PGlite. */
import { stagingDatabase } from '../../tests/db/staging-bootstrap.mjs';
import { loadLayer, fileSql } from '../staging/common.mjs';
import { scenarioIds, scenarioSql, snapshotSql } from './scenario.mjs';
const id = n => `44000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const allowedTables = ['trip_members','trip_bucket_list','trips','trip_plans','candidate_votes','travel_timeline_refs','flight_segments','lodging_stays'];
const functions = ['app_current_membership','app_trip_authorization_facts','app_trip_summaries','app_formal_itinerary','app_pretrip_items','app_pretrip_voters','app_destinations_read'];
function name(s) { if (!/^[a-z_]+$/.test(s)) throw new Error('OFFLINE_QUERY'); return `"${s}"`; }
export function pgliteClient(db, actor) {
 const query = (source, params, rpc) => {
  let columns='*', filters=[], order=[], limit=null, offset=0, single=false;
  const builder = {
   select(s) { columns=s; return builder; }, eq(k,v) { filters.push([k,'=',v]);return builder; }, neq(k,v) { filters.push([k,'<>',v]);return builder; }, gt(k,v) { filters.push([k,'>',v]);return builder; },
   in(k,v) { filters.push([k,'in',v]);return builder; }, order(k) { order.push(name(k));return builder; }, limit(n) { limit=n;return builder; },
   range(a,b) { offset=a;limit=b-a+1;return builder; }, maybeSingle() { single=true;return builder; },
   async then(resolve,reject) {
    try {
     const args=[]; const bind=v=>{args.push(v);return '$'+args.length;};
     const from = rpc ? `public.${name(source)}(${Object.values(params).map(bind).join(',')})` : `public.${name(source)}`;
     const scalar = rpc && ['app_current_membership','app_trip_authorization_facts','app_destinations_read'].includes(source);
     const select = scalar ? 'r as value' : columns === '*' ? '*' : columns.split(',').map(k=>k.endsWith('_local')?`replace(${name(k)}::text,' ','T') as ${name(k)}`:name(k)).join(',');
     const where = filters.map(([k,op,v])=>op==='in'?`${name(k)}=any(${bind(v)}::uuid[])`:`${name(k)}${op}${bind(v)}`).join(' and ');
     await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.user,role:'authenticated'})]);
     await db.exec('set role authenticated');
     let rows;
     try { rows=(await db.query(`select ${select} from ${from} r${where?' where '+where:''}${order.length?' order by '+order.join(','):''}${limit!==null?' limit '+bind(limit):''}${offset?' offset '+bind(offset):''}`,args)).rows; }
     finally { await db.exec('reset role'); }
     // Keep timestamp WITHOUT timezone as local text before the driver applies host TZ.
     // PostgREST serializes SQL DATE as YYYY-MM-DD; PGlite returns a JS Date.
     rows=rows.map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v instanceof Date && k.endsWith('_date')?v.toISOString().slice(0,10):v])));
     resolve({data:scalar?rows[0]?.value??null:single?rows[0]??null:rows,error:null});
    } catch(e) { if(reject) { resolve({data:null,error:e}); } else throw e; }
   },
  };
  return builder;
 };
 return {
  from(table) { if(!allowedTables.includes(table)) throw new Error('OFFLINE_QUERY'); return query(table,{},false); },
  rpc(fn,params={}) { if(!functions.includes(fn)) throw new Error('OFFLINE_QUERY');return query(fn,params,true); },
  auth: { async getUser(token) { return {data:{user:token===`offline-${actor.user}`?{id:actor.user}:null},error:null}; } },
 };
}
export async function pgliteFixture({ disposableReal = false, extras = true, mates = process.env.DB_TEST_TRAVEL_MATES === '1' } = {}) {
 // Only the existing DB test runner may opt into its guarded disposable PG17.
 if (process.env.DB_TEST_URL && !(disposableReal && process.env.DB_TEST_DISPOSABLE === '1')) throw new Error('AI_OPS_OFFLINE_ONLY');
 const db = await stagingDatabase();
 try {
  for (const entry of (await loadLayer('upgrade')).files) await db.exec(await fileSql(entry));
  const actors=['organizer','member','summary','uninvited','revoked'].map((role,n)=>({user:id(n+1),member:id(n+11),email:`local-ai-${role}@example.test`}));
  for(const actor of actors) {
   await db.query('insert into auth.users(id,email) values($1,$2)',[actor.user,actor.email]);
   await db.query("insert into trip_members(id,nickname,user_id,email,status) values($1,'合成帳號',$2,$3,'active')",[actor.member,actor.user,actor.email]);
  }
  const trip=id(80),group=id(70);
  await db.query("insert into groups(id,name) values($1,'合成群組')",[group]);
  await db.query("insert into group_members(group_id,member_id,role) values($1,$2,'admin'),($1,$3,'member')",[group,actors[0].member,actors[1].member]);
  await db.query("insert into trips(id,name,group_id,organizer_member_id,start_date,end_date) values($1,'合成',$2,$3,'2035-01-16','2035-01-20')",[trip,group,actors[0].member]);
  await db.query("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'group_member'),($1,$3,'group_member') on conflict do nothing",[trip,actors[0].member,actors[1].member]);
  const fixture=scenarioIds({trip,group,actors});
  await db.exec(scenarioSql(fixture, {extras}));
  // Opt-in regression overlay: run existing read/proposal suites with Stage 1 installed.
  if (mates) {
   for(const name of ['01_ai_connect','02_ai_confirmations','03_ai_drafts','04_ai_create','05_ai_expense']) await db.exec(await (await import('node:fs/promises')).readFile(new URL('../../supabase/production/ai/'+name+'.sql',import.meta.url),'utf8'));
   await db.exec(await (await import('node:fs/promises')).readFile(new URL('../../supabase/production/ai/06_travel_mates.sql',import.meta.url),'utf8'));
  }
  return { db, fixture, client:role=>pgliteClient(db,actors[['organizer','member','summary','uninvited','revoked'].indexOf(role)]), snapshot:async()=>(await db.query(snapshotSql(fixture))).rows[0].snapshot };
 } catch(e) { await db.close();throw e; }
}
