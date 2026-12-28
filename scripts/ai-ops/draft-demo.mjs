/** Four-stop demonstration. All fixture mutations stay in this trusted local driver. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { internalSession } from './write-session.ts';
import { sessionRead } from './session.ts';
import { applyInternal, draftInput } from './draft-fixture.mjs';
import { startGateway } from '../ai-gateway/server.mjs';
import { httpClient } from '../ai-gateway/client-http.mjs';
import { mcpClient } from '../ai-gateway/client-mcp.mjs';
import { readOperations } from '../../lib/ai-ops/contracts.ts';
// Shared by both fresh trips: every internal operation resolves the current login.
export function draftAuth(runner,login) {
 return {
  session:async(role='organizer')=>{const s=await runner.session(role);return internalSession(s.client,s.token);},
  relogin:async()=>{const fresh=await login();await fresh.session('organizer');runner=fresh;return {read:input=>fresh.read('organizer',input)};},
 };
}
export async function freshDraftTrip(r,label='四站示範') {
 const trip=randomUUID(),official=randomUUID(),lunch=randomUUID();
 const actor=r.fixture.actors[0];
 await r.db.query("insert into trips(id,name,group_id,organizer_member_id,visibility,start_date,end_date,start_timezone,end_timezone,manual_lifecycle) values($1,$2,$3,$4,'limited','2035-01-30','2035-02-03','Asia/Seoul','Asia/Seoul','planning')",[trip,'合成'+label,r.fixture.group,actor.member]);
 await r.db.query("insert into trip_participants(trip_id,member_id,kind) values($1,$2,'group_member'),($1,$3,'group_member') on conflict do nothing",[trip,actor.member,r.fixture.actors[1].member]);
 await r.db.query("insert into trip_plans(id,trip_id,name) values($1,$2,'既有正式方案')",[official,trip]);
 await r.db.query('update trips set active_plan_id=$1 where id=$2',[official,trip]);
 await r.db.query("insert into trip_itinerary(trip_id,plan_id,day,location,start_time,end_time,item_type) values($1,$2,3,'合成既有正式行程','09:00','10:00','activity')",[trip,official]);
 await r.db.query("insert into trip_bucket_list(id,trip_id,title,category) values($1,$2,'安國站周邊室內餐廳（店家待選）','restaurant')",[lunch,trip]);
 await r.db.query('insert into app_destinations.settings(trip_id,day_zero) values($1,false)',[trip]);
 return {...r,fixture:{...r.fixture,trip,official,lunch}};
}
async function rows(r,table) {return (await r.db.query(`select * from ${table} where trip_id=$1 order by id`,[r.fixture.trip])).rows;}
async function undo(r,receipt,id) {
 const i={operation:'undo_action',scope:{tripId:r.fixture.trip,requestId:id,expectedVersion:await (await r.session()).version(r.fixture.trip)},batchId:receipt.batchId,receiptId:receipt.batchId};
 return applyInternal(r,i);
}
async function add(r,id,names) {
 return applyInternal(r,{operation:'add_candidates',scope:{tripId:r.fixture.trip,requestId:id,expectedVersion:await (await r.session()).version(r.fixture.trip)},candidates:names.map((name,n)=>({clientRef:'c'+n,name,category:'attraction',mapIds:{osm:'synthetic-'+id+'-'+n}})),selectedRefs:names.map((_,n)=>'c'+n)});
}
export async function draftScenario(base,{transport=true,emit=console.log}={}) {
 const r=await freshDraftTrip(base),trip=r.fixture.trip,prefix=randomUUID(),baseline=await rows(r,'trip_itinerary');
 assert.equal((await rows(r,'trip_bucket_list')).length,1);assert.equal((await rows(r,'trip_plans')).length,1);
 const a=await add(r,prefix+'-A',['星空圖書館','首爾工藝博物館','東大門設計廣場']);
 const candidates=await rows(r,'trip_bucket_list'),nameToId=Object.fromEntries(candidates.map(c=>[c.title,c.id]));
 const names=['首爾工藝博物館','安國站周邊室內餐廳（店家待選）','東大門設計廣場','星空圖書館'];
 const i=await draftInput(r,prefix+'-B',names.map((name,n)=>({candidateId:nameToId[name],day:3,start:['10:00','12:00','14:00','17:00'][n],end:['11:00','13:00','15:00','18:00'][n]})),'第三天｜雨天室內備案');
 const b=await applyInternal(r,i),draftId=b.fullReceipt.draftId;
 assert.ok(draftId);assert.deepEqual((await (await r.session()).execute({...i,authorizationId:b.authorizationId})).fullReceipt,b.fullReceipt);
 const stops=(await rows(r,'trip_itinerary')).filter(s=>s.plan_id===draftId);assert.deepEqual(stops.map(s=>s.location).sort(),[...names].sort());assert.ok(stops.every(s=>s.plan_id===draftId));
 // p obtains a fresh Auth login; mock rebuilds the caller session adapter (no OAuth claim).
 const source=await r.relogin();let gateway;const clients=[];
 try {
  if(transport) {
   gateway=await startGateway({testMode:true,source:{mode:r.mode,read:source.read}});
   clients.push(httpClient(gateway.base,gateway.auth.bind('conn-sites',{operations:readOperations})),await mcpClient(gateway.base,gateway.auth.bind('conn-claude',{operations:readOperations})));
  }else clients.push({call:async(operation,input)=>({result:await source.read({...input,operation})}),close:async()=>{}});
  const verify=async()=>{
   for(const client of clients) {
    const list=(await client.call('list_drafts',{tripId:trip})).result;assert.equal(list.ok,true,JSON.stringify(list));
    const draft=list.data.items.find(d=>d.id===draftId);assert.deepEqual(draft,{id:draftId,name:i.name});
    const read=(await client.call('get_itinerary',{tripId:trip,day:3,draft})).result;assert.equal(read.ok,true,JSON.stringify(read));
    const readIds=read.data.timed.map(s=>s.id).sort();assert.deepEqual(readIds,stops.map(s=>s.id).sort());
    assert.deepEqual(read.data.timed.map(s=>s.name),names);
    const official=(await client.call('get_itinerary',{tripId:trip,day:3})).result;assert.equal(official.ok,true);
    assert.deepEqual(official.data.timed.map(s=>s.id).sort(),baseline.map(s=>s.id).sort());
    assert.equal((await r.db.query('select active_plan_id from trips where id=$1',[trip])).rows[0].active_plan_id,r.fixture.official);
   }
  };
  await verify();
  const u=await undo(r,a.fullReceipt,prefix+'-undo-A');assert.equal(u.data.undo.undoableIds.length,0);assert.equal(u.data.undo.protectedRows.length,3);assert.ok(u.data.undo.protectedRows.every(s=>s.reasons.includes('placed')));
  const activity=await (await r.session()).listActivity({operation:'list_activity',tripId:trip,onlyOwnUndoableImportBatches:true});
  const batchA=activity.items.find(item=>item.batchId===a.fullReceipt.batchId);assert.ok(batchA);assert.equal(batchA.undoableCount,0);assert.equal(batchA.protectedCount,3);
  await verify();assert.deepEqual((await rows(r,'trip_itinerary')).filter(s=>s.plan_id!==draftId),baseline);
  assert.deepEqual((await rows(r,'trip_itinerary')).filter(s=>s.plan_id===draftId),stops);
  const free=await add(r,prefix+'-free',['合成獨立一','合成獨立二','合成獨立三']);assert.equal((await undo(r,free.fullReceipt,prefix+'-undo-free')).data.undo.undoableIds.length,3);
  const mixed=await add(r,prefix+'-mixed',['合成混合一','合成混合二','合成混合三']);
  await r.db.query('insert into candidate_votes(trip_id,candidate_id,member_id,preference) values($1,$2,$3,0)',[trip,mixed.fullReceipt.createdIds[0],r.fixture.actors[1].member]);
  const m=await undo(r,mixed.fullReceipt,prefix+'-undo-mixed');assert.equal(m.data.undo.undoableIds.length,2);assert.equal(m.data.undo.protectedRows.length,1);
  // Separate fresh trip: undo of the actual draft, then changed/active protection.
  const other=await freshDraftTrip(base,'草案撤銷');const placement={candidateId:other.fixture.lunch,day:3,start:'10:00',end:'11:00'};
  const d=await applyInternal(other,await draftInput(other,prefix+'-undo-draft',[placement],'合成可撤草案'));
  assert.equal((await undo(other,d.fullReceipt,prefix+'-remove-draft')).data.undo.undoableIds.length,2);
  const protectedDraft=await applyInternal(other,await draftInput(other,prefix+'-protected-draft',[placement],'合成保護草案'));
  await other.db.query("update trip_itinerary set location='合成修改站' where plan_id=$1",[protectedDraft.fullReceipt.draftId]);
  assert.equal((await undo(other,protectedDraft.fullReceipt,prefix+'-changed-draft')).data.undo.protectedRows.length,2);
  await other.db.query('update trips set active_plan_id=$1 where id=$2',[protectedDraft.fullReceipt.draftId,other.fixture.trip]);
  const active=await undo(other,protectedDraft.fullReceipt,prefix+'-active-draft');assert.equal(active.data.undo.undoableIds.length,0);assert.ok(active.data.undo.protectedRows.some(s=>s.reasons.includes('active_plan')));
  const summary={coreDemoComplete:true,mode:r.mode,tripId:trip,A:a.fullReceipt.batchId,B:b.fullReceipt.batchId,draftId,stopIds:stops.map(s=>s.id),draftStops:names,undoA:{removed:0,protected:3},independent:{removed:3},mixed:{removed:2,protected:1},draftUndo:2,changedAndActiveProtected:true,officialPlanDiff:0,transport:transport?'authorized local HTTP + MCP':'direct caller test (transport not run)',relogin:r.mode==='p'?'fresh synthetic Auth login':'mock session only'};
  emit(JSON.stringify(summary));return summary;
 }finally {await Promise.all(clients.map(c=>c.close()));await gateway?.close();}
}
export async function draftDemo(layer,{transport=true}={}) {
 let r;
 if(layer==='mock') {
  const {draftFixture}=await import('./draft-fixture.mjs');const {importTestClient}=await import('./write-fixture.mjs');r=await draftFixture();
  const relogin=async()=>{const actor=r.fixture.actors[0],client=importTestClient(r.db,r.client('organizer'),actor);return {read:input=>sessionRead(client,`offline-${actor.user}`,input)};};
  r={...r,mode:'mock',relogin};
 }else if(layer==='p') {
  const {draftSql}=await import('./draft-sql.mjs');draftSql({layer:'p',command:'status'});
  const {realRunner}=await import('./real.mjs');const {perfTarget}=await import('../local/perf-sql.mjs');const {default:pg}=await import('pg');
  const runner=await realRunner(),db=new pg.Client({connectionString:perfTarget().DB_URL});await db.connect();
  r={...runner,db,mode:'p',close:()=>db.end(),...draftAuth(runner,realRunner)};
  const auth=await runner.session('organizer');
  try {
  for(let n=0;;n++) {const check=await auth.client.rpc('ai_ops_p4b3_draft',{p_trip:runner.fixture.trip,p_action:'read',p_id:randomUUID()});if(check.error?.message==='CONFIRMATION_REQUIRED')break;if(check.error?.code!=='PGRST202' || n>=120)throw new Error('P4B3_RPC_NOT_READY');await new Promise(resolve=>setTimeout(resolve,250));}
  }catch(e){await db.end();throw e;}
 }else throw new Error('P4B3_LAYER');
 try{return await draftScenario(r,{transport});}finally{await r.close();}
}
if(process.argv[1] && new URL(import.meta.url).pathname===process.argv[1]) {
 const args=process.argv.slice(2);
 if(args.length!==2 || args[0]!=='--layer' || !['mock','p'].includes(args[1])) throw new Error('P4B3_ARGS');
 draftDemo(args[1]).catch(()=>{console.error('FAIL P4B3_DEMO (private details omitted)');process.exitCode=1;});
}
