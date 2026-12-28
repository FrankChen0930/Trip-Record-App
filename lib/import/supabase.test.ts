import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SupabaseImportRepository, SupabaseImportAuthorizer, localImportEnabled, type ImportClient } from './supabase.ts';
import { ImportService, type Receipt } from './service.ts';
import type { ImportPermission, ImportRequest } from '../domain/import-contract.ts';
const target={type:'trip' as const,id:'00000000-0000-4000-8000-000000000080'};
const actor={id:'member'};
const request:ImportRequest={schema_version:'1.0',request_id:'adapter',target,mode:'preview',items:[{client_ref:'a',kind:'note',payload:{title:'合成'},sources:[],depends_on:[]}]};
function fake() {
 const calls:{name:string;args:Record<string,unknown>}[]=[];let failure=false;
 const permission:ImportPermission={actorMemberId:actor.id,canWrite:true,allowedTargets:[target],scopes:[{target,listIds:[],planIds:[],memberIds:[]}],canFillSharedPlaces:true,allowPersonalPreferences:false,supportedKinds:['candidate','place','note','guide','checklist','plan_draft','itinerary'],candidateTarget:true};
 const client:ImportClient={rpc:async(name,args)=>{calls.push({name,args});return {data:name==='app_import_access'?permission:name==='app_import_read'?{version:'1',places:[],records:[]}:name==='app_import_history'?[]:null,error:failure?{message:'IMPORT_FORBIDDEN'}:null};}};
 return {client,calls,deny:()=>{failure=true;},permission};
}
test('real adapter requires local auth or explicit production enablement; misconfigured production refuses',()=>{
 const env={NEXT_PUBLIC_FEATURE_AI_IMPORT:'1',NEXT_PUBLIC_LOCAL_AUTH:'1',NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:55521',NODE_ENV:'development'};
 assert.equal(localImportEnabled(env),true);
 assert.throws(()=>localImportEnabled({...env,NODE_ENV:'production'}),/AI_IMPORT_CONFIGURATION_REQUIRED/);
 assert.equal(localImportEnabled({NODE_ENV:'production',NEXT_PUBLIC_FEATURE_AI_IMPORT:'1',AI_IMPORT_ENABLED:'true'}),true);
 for(const patch of [{NEXT_PUBLIC_FEATURE_AI_IMPORT:'0'},{NEXT_PUBLIC_LOCAL_AUTH:'0'},{VERCEL_ENV:'preview'},{NEXT_PUBLIC_SUPABASE_URL:'https://example.test'}])assert.equal(localImportEnabled({...env,...patch}),false);
});
test('repository delegates read/apply/history/undo and never supplies an RPC actor',async()=>{
 const f=fake(),r=new SupabaseImportRepository(f.client,target);
 await r.read(actor,request);await r.find(actor,request);await r.batch(actor,target,'batch');await r.history(actor,target);await r.undo(actor,'batch');
 assert.deepEqual(f.calls.map(c=>c.name),['app_import_read','app_import_history','app_import_history','app_import_history','app_import_undo']);
 assert.ok(f.calls.every(c=>!('p_actor' in c.args) && c.args.p_trip===target.id));
 f.deny();await assert.rejects(r.history(actor,target),/IMPORT_FORBIDDEN/);
 assert.throws(()=>r.read(actor,{...request,target:{type:'personal',id:'fake'}}),/僅支援/);
});
test('authorizer rejects substituted actor and queries current permissions each time',async()=>{
 const f=fake(),a=new SupabaseImportAuthorizer(f.client,actor.id);
 await assert.rejects(a.authorize({id:'forged'},request),/Permission denied/);assert.equal(f.calls.length,0);
 await a.authorize(actor,request);f.deny();await assert.rejects(a.authorize(actor,request),/IMPORT_FORBIDDEN/);
});
test('existing ImportService presents unsupported kinds and unknown blanks fail closed',async()=>{
 const f=fake();
 const client:ImportClient={rpc:async(name,args)=>name==='app_import_read'?{data:{version:'1',places:[{id:'candidate',mapIds:{google:'same'},fields:{name_zh:{value:'合成'},address:{value:null,state:'unknown'},lat:{value:0},reservation_required:{value:false}}}]},error:null}:f.client.rpc(name,args)};
 const s=new ImportService(new SupabaseImportRepository(client,target),new SupabaseImportAuthorizer(client,actor.id),{now:()=> '2026-12-26T00:00:00Z'},{next:()=> 'batch'});
 const unsupported=await s.preview(actor,JSON.stringify({...request,items:[{...request.items[0],kind:'settings',payload:{currency:'TWD'}}]}));
 assert.equal(unsupported.items[0].classification,'REJECTED');assert.match(unsupported.items[0].reasons.join(),/尚未支援/);assert.deepEqual(unsupported.confirmableRefs,[]);
 const p=await s.preview(actor,JSON.stringify({...request,mode:'direct',items:[{...request.items[0],kind:'candidate',payload:{name_zh:'合成',map_ids:{google:'same'},address:'合成地址'}}]}));
 assert.equal(p.items[0].classification,'REQUIRES_CONFIRMATION');assert.deepEqual(p.writeNowRefs,[]);assert.deepEqual(p.confirmableRefs,['a']);
 for(const payload of [{lat:1},{reservation_required:true}]) {
 const q=await s.preview(actor,JSON.stringify({...request,items:[{...request.items[0],kind:'candidate',payload:{name_zh:'合成',map_ids:{google:'same'},...payload}}]}));assert.equal(q.items[0].classification,'CONFLICT');assert.deepEqual(q.confirmableRefs,[]);
 }
});
test('apply forwards full immutable plan/receipt to one transactional RPC',async()=>{
 const f=fake();const r=new SupabaseImportRepository(f.client,target);
 const input={preview:{request},operations:[],receipt:{batchId:'batch'} as Receipt} as Parameters<typeof r.apply>[0];
 await r.apply(input);assert.equal(f.calls[0].name,'app_import_apply');assert.equal(f.calls[0].args.p_input,input);
});
test('adding a different map platform to a populated identity is a conflict, never silently dropped',async()=>{
 const f=fake();const client:ImportClient={rpc:async(name,args)=>name==='app_import_read'?{data:{version:'1',places:[{id:'c',mapIds:{google:'same'},fields:{name_zh:{value:'合成'}}}]},error:null}:f.client.rpc(name,args)};
 const s=new ImportService(new SupabaseImportRepository(client,target),new SupabaseImportAuthorizer(client,actor.id),{now:()=> '2026-12-26T00:00:00Z'},{next:()=> 'batch'});
 const p=await s.preview(actor,JSON.stringify({...request,items:[{...request.items[0],kind:'candidate',payload:{name_zh:'合成',map_ids:{google:'same',naver:'new'}}}]}));
 assert.equal(p.items[0].classification,'CONFLICT');assert.deepEqual(p.confirmableRefs,[]);
});

function countedService() {
 const f = fake();
 let history: Receipt[] = [], version = '1';
 const client: ImportClient = { rpc: async (name, args) => {
  const response = await f.client.rpc(name, args);
  if (response.error) return response;
  if (name === 'app_import_history') return { data: structuredClone(history), error: null };
  if (name === 'app_import_read') return { data: { version, places: [], records: [] }, error: null };
  if (name === 'app_import_apply') {
   const input = args.p_input as Parameters<SupabaseImportRepository['apply']>[0];
   const receipt = { ...input.receipt, committed: { ...input.receipt.committed, ...Object.fromEntries(input.operations.map(op => [op.clientRef, `synthetic-${op.clientRef}`])) }, appliedHashes: [...input.receipt.appliedHashes, input.preview.hash] };
   version = String(Number(version) + 1);
   history = [receipt];
   return { data: receipt, error: null };
  }
  return response;
 } };
 const service = new ImportService(new SupabaseImportRepository(client, target), new SupabaseImportAuthorizer(client, actor.id), { now: () => '2026-12-26T00:00:00Z' }, { next: () => 'batch' });
 return { ...f, service, names: () => f.calls.map(c => c.name), reset: () => { f.calls.length = 0; }, changeVersion: () => { version = '2'; } };
}

test('preview action service reads one snapshot and one history; separate requests stay fresh', async () => {
 const f = countedService();
 const first = await f.service.previewWithHistory(actor, JSON.stringify(request));
 assert.deepEqual(first.history, []);
 assert.deepEqual(f.names(), ['app_import_access', 'app_import_history', 'app_import_read']);
 f.reset(); f.changeVersion();
 const next = await f.service.previewWithHistory(actor, JSON.stringify(request));
 assert.equal(next.preview.snapshot.version, '2');
 assert.notEqual(next.preview.hash, first.preview.hash);
 assert.deepEqual(f.names(), ['app_import_access', 'app_import_history', 'app_import_read']);
});

test('apply and replay each reauthorize and read once; stale version never reaches apply RPC', async () => {
 const f = countedService(), { preview } = await f.service.previewWithHistory(actor, JSON.stringify(request));
 f.reset();
 const receipt = await f.service.apply(actor, preview, ['a'], preview.hash);
 assert.deepEqual(f.names(), ['app_import_access', 'app_import_history', 'app_import_read', 'app_import_apply']);
 f.reset();
 assert.deepEqual(await f.service.apply(actor, preview, ['a'], preview.hash), receipt);
 assert.deepEqual(f.names(), ['app_import_access', 'app_import_history', 'app_import_read']);
 f.reset(); f.deny();
 await assert.rejects(f.service.apply(actor, preview, ['a'], preview.hash), /IMPORT_FORBIDDEN/);
 assert.deepEqual(f.names(), ['app_import_access']);
 const stale = countedService(), p = await stale.service.preview(actor, JSON.stringify(request));
 stale.reset(); stale.changeVersion();
 await assert.rejects(stale.service.apply(actor, p, ['a'], p.hash), /invalidated/);
 assert.deepEqual(stale.names(), ['app_import_access', 'app_import_history', 'app_import_read', 'app_import_history']);
});

test('partial batch continuation reuses its fresh snapshot and receipt within apply', async () => {
 const f = countedService();
 const partial = { ...request, items: [...request.items, { ...request.items[0], client_ref: 'b', payload: { title: '合成另一筆' } }] };
 const first = await f.service.previewWithHistory(actor, JSON.stringify(partial));
 await f.service.apply(actor, first.preview, ['a'], first.preview.hash);
 const next = await f.service.previewWithHistory(actor, JSON.stringify(partial));
 f.reset();
 await f.service.apply(actor, next.preview, ['b'], next.preview.hash);
 assert.deepEqual(f.names(), ['app_import_access', 'app_import_history', 'app_import_read', 'app_import_apply']);
 f.reset();
 await assert.rejects(f.service.previewWithHistory(actor, JSON.stringify({ ...partial, items: request.items })), /content conflict/);
 assert.deepEqual(f.names(), ['app_import_access', 'app_import_history']);
});
