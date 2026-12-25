// Run ONLY after local layer C start + seed. Never starts Docker or applies SQL.
// node --experimental-strip-types scripts/local/verify-import.mjs --layer c
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { entry, options, request, status } from './common.mjs';
import { emailFor, uuid, readCredentials } from './seed-data.mjs';
import { ImportService } from '../../lib/import/service.ts';
import { SupabaseImportRepository, SupabaseImportAuthorizer, importRpc } from '../../lib/import/supabase.ts';
export async function verifyImport(o) {
 if(o.layer!=='c')throw new Error('LOCAL_IMPORT_LAYER_C_REQUIRED');
 const s=status('c'),credentials=readCredentials('c'),sessions=[];
 async function login(who) {
  const res=await request(s.API_URL,'/auth/v1/token?grant_type=password',s.ANON_KEY,{method:'POST',body:{email:emailFor(who),password:credentials.password}});
  if(!res.ok)throw new Error('LOCAL_IMPORT_LOGIN');const session=await res.json();sessions.push(session);
  const verified=await request(s.API_URL,'/auth/v1/user',s.ANON_KEY,{token:session.access_token});
  if(!verified.ok)throw new Error('LOCAL_IMPORT_SESSION');const user=await verified.json();
  const members=await request(s.API_URL,`/rest/v1/trip_members?select=id&user_id=eq.${user.id}`,s.ANON_KEY,{token:session.access_token});
  if(!members.ok)throw new Error('LOCAL_IMPORT_MEMBER');const rows=await members.json();assert.equal(rows.length,1);
  const client={rpc:async(name,args)=>{
   const r=await request(s.API_URL,`/rest/v1/rpc/${name}`,s.ANON_KEY,{method:'POST',body:args,token:session.access_token});
   const data=r.status===204?null:await r.json();return {data:r.ok?data:null,error:r.ok?null:{message:data.message??'LOCAL_IMPORT_RPC'}};
  }};
  return {client,actor:{id:rows[0].id},session};
 }
 try {
  const owner=await login('owner'),alpha=await login('alpha');
  const tripId=randomUUID(),name=`合成匯入驗證 ${randomUUID()}`;
  const created=await request(s.API_URL,'/rest/v1/trips',s.ANON_KEY,{method:'POST',token:owner.session.access_token,body:{id:tripId,name,group_id:uuid(10),start_date:new Date(Date.now()+30*86400000).toISOString().slice(0,10),end_date:new Date(Date.now()+34*86400000).toISOString().slice(0,10)}});
  if(!created.ok)throw new Error('LOCAL_IMPORT_CREATE_TRIP');
  await importRpc(owner.client,'app_add_trip_participant',{p_trip:tripId,p_member:alpha.actor.id});
  const target={type:'trip',id:tripId};
  const make=who=>new ImportService(new SupabaseImportRepository(who.client,target),new SupabaseImportAuthorizer(who.client,who.actor.id),{now:()=>new Date().toISOString()},{next:randomUUID});
  const service=make(alpha),req={schema_version:'1.0',request_id:randomUUID(),mode:'preview',target,items:[{client_ref:'candidate',kind:'candidate',payload:{name_zh:name,map_ids:{google:`synthetic-${randomUUID()}`}},sources:[],depends_on:[]}]};
  const preview=await service.preview(alpha.actor,JSON.stringify(req));await importRpc(alpha.client,'app_import_prepare',{p_trip:tripId,p_preview:preview});
  const retries=await Promise.all([service.apply(alpha.actor,preview,['candidate'],preview.hash),service.apply(alpha.actor,preview,['candidate'],preview.hash)]);
  const receipt=retries[0];assert.deepEqual(retries[1],receipt);assert.equal(receipt.createdIds.length,1);
  assert.deepEqual(await service.apply(alpha.actor,preview,['candidate'],preview.hash),receipt);
  const fresh=make(alpha);assert.ok((await fresh.history(alpha.actor,req)).some(r=>r.batchId===receipt.batchId));
  const conflict=structuredClone(req);conflict.items[0].payload.name_zh+='變更';
  const cp=await service.preview(alpha.actor,JSON.stringify(conflict));
  await assert.rejects(service.apply(alpha.actor,cp,['candidate'],cp.hash),/Idempotency content conflict/);
  const staleRequest={...req,request_id:randomUUID(),items:[{client_ref:'stale',kind:'note',payload:{title:`合成過期預覽 ${randomUUID()}`},sources:[],depends_on:[]}]};
  const stale=await service.preview(alpha.actor,JSON.stringify(staleRequest));await importRpc(alpha.client,'app_import_prepare',{p_trip:tripId,p_preview:stale});
  const edited=await request(s.API_URL,`/rest/v1/trips?id=eq.${tripId}`,s.ANON_KEY,{method:'PATCH',token:owner.session.access_token,body:{name:name+' 已更新'}});
  if(!edited.ok)throw new Error('LOCAL_IMPORT_EDIT_TRIP');
  await assert.rejects(service.apply(alpha.actor,stale,['stale'],stale.hash),/Preview invalidated|PREVIEW_VERSION_CONFLICT/);
  await importRpc(owner.client,'app_remove_trip_participant',{p_trip:tripId,p_member:alpha.actor.id});
  await assert.rejects(service.apply(alpha.actor,preview,['candidate'],preview.hash),/IMPORT_FORBIDDEN/);
  await assert.rejects(fresh.history(alpha.actor,req),/IMPORT_FORBIDDEN/);
  await importRpc(owner.client,'app_add_trip_participant',{p_trip:tripId,p_member:alpha.actor.id});
  assert.deepEqual((await fresh.undo(alpha.actor,req,receipt.batchId)).undoableIds,receipt.createdIds);
  assert.deepEqual((await fresh.undo(alpha.actor,req,receipt.batchId)).noopIds,receipt.createdIds);
  console.log('PASS LOCAL_IMPORT_APPLY_REPLAY_CONFLICT_REVOKE_UNDO');
  // C06: fifty rows in one batch, five edited by a companion afterwards; undo removes exactly the other 45.
  const refs=Array.from({length:50},(_,i)=>`bulk-${i}`);
  const bulk={...req,request_id:randomUUID(),items:refs.map((ref,i)=>({client_ref:ref,kind:'note',payload:{title:`合成批次 ${i}`,text:'原始內容'},sources:[],depends_on:[]}))};
  const bp=await service.preview(alpha.actor,JSON.stringify(bulk));await importRpc(alpha.client,'app_import_prepare',{p_trip:tripId,p_preview:bp});
  const br=await service.apply(alpha.actor,bp,refs,bp.hash);assert.equal(br.createdIds.length,50);
  const kept=br.createdIds.slice(0,5);
  const touched=await request(s.API_URL,`/rest/v1/trip_memos?id=in.(${kept.join(',')})`,s.ANON_KEY,{method:'PATCH',token:alpha.session.access_token,body:{content:'旅伴後續修改'}});assert.ok(touched.ok);
  const bu=await fresh.undo(alpha.actor,bulk,br.batchId);assert.equal(bu.undoableIds.length,45);
  assert.deepEqual(bu.protectedRows.map(r=>r.id).sort(),[...kept].sort());
  const left=await (await request(s.API_URL,`/rest/v1/trip_memos?select=id,content&trip_id=eq.${tripId}&title=like.*批次*`,s.ANON_KEY,{token:alpha.session.access_token})).json();
  assert.equal(left.length,5);assert.ok(left.every(r=>r.content==='旅伴後續修改'));
  console.log('PASS LOCAL_IMPORT_C06_50_ROWS_UNDO_45_KEEP_5');
  // Keep uniquely named synthetic trip + immutable receipts for restart inspection.
 } finally {
  for(const session of sessions) {
   const r=await request(s.API_URL,'/auth/v1/logout?scope=local',s.ANON_KEY,{method:'POST',token:session.access_token});
   if(!r.ok)throw new Error('LOCAL_IMPORT_LOGOUT');
  }
 }
}
entry({url:import.meta.url,run:()=>verifyImport(options())});
