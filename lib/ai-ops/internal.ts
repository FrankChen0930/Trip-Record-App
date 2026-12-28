/** Trusted App/test-driver entry only. Never register these methods as external tools. */
import { randomUUID } from 'node:crypto';
import { canonical } from '../domain/import-contract.ts';
import type { ImportRequest, UndoPlan } from '../domain/import-contract.ts';
import { ImportService } from '../import/service.ts';
import type { Receipt, Preview, ApplyInput } from '../import/service.ts';
import { SupabaseImportRepository, SupabaseImportAuthorizer, importRpc } from '../import/supabase.ts';
import type { ImportClient } from '../import/supabase.ts';
import { authorizeTripAction } from '../server/authorization.ts';
import type { RequestContext } from '../server/context.ts';
import { ServerDataError, uuid } from '../server/errors.ts';

export interface InternalScope { tripId: string; requestId: string; expectedVersion: string }
export interface SelectedCandidate { clientRef: string; name: string; category: string; mapIds?: Record<string, string> }
export type Preparation =
 | { operation: 'add_candidates'; scope: InternalScope; candidates: SelectedCandidate[]; selectedRefs: string[] }
 | { operation: 'create_plan_draft'; scope: InternalScope; name: string; active: false; placements: { candidateId: string; day: number; start: string; end: string }[] }
 | { operation: 'undo_action'; scope: InternalScope; batchId: string; receiptId: string };
export type Execution = Preparation & { authorizationId: string };
export interface Confirmation {
 id: string; trip: string; operation: Preparation['operation']; request_id: string; content: unknown;
 body: { operation: Preparation['operation']; requestId: string; version: string; content: Preparation; identity?: unknown; preview?: Preview; selection?: string[]; undo?: UndoPlan; receipt?: Receipt; batchId?: string; receiptId?: string };
 expires_at: string; confirmed: boolean; result: Receipt | UndoPlan | null;
}
export interface SafeReceipt { batchId: string; receiptId: string; requestId: string; createdIds: string[]; updatedIds: string[]; draftId?: string }
export interface OperationResult { replayed: boolean; receipt?: SafeReceipt; undo?: SafeUndo }
export interface SafeUndo { undoableIds: string[]; protectedRows: { id: string; reasons: string[] }[]; noopIds: string[] }
export function receiptSummary(r: Receipt): SafeReceipt {
 return { batchId: r.batchId, receiptId: r.batchId, requestId: r.requestId, createdIds: [...r.createdIds], updatedIds: [...r.updatedIds], ...('draftId' in r ? {draftId:String(r.draftId)} : {}) };
}
const reasons = new Set(['voted','listed','private_notes_by_others','own_private_note','referenced_note','placed','referenced_plan','referenced_ticket_status','referenced_itinerary','active_plan','edited_later','referenced']);
export function undoSummary(u: UndoPlan): SafeUndo {
 return { undoableIds: [...u.undoableIds], noopIds: [...u.noopIds], protectedRows: u.protectedRows.map(r => ({ id: r.id, reasons: r.reasons.map(v => reasons.has(v) ? v : 'referenced') })) };
}
function fail(code: string): never { throw new ServerDataError(code, 403); }
function object(v: unknown): Record<string, unknown> {
 if (!v || typeof v !== 'object' || Array.isArray(v)) return fail('INVALID_INPUT');
 return v as Record<string, unknown>;
}
function only(v: Record<string, unknown>, keys: string[]) {
 if (Object.keys(v).some(k => !keys.includes(k))) fail('INVALID_INPUT');
}
function text(v: unknown, max: number): string {
 if (typeof v !== 'string' || !v.trim() || v.length > max) return fail('INVALID_INPUT');
 return v;
}
/** Both preview and execute reject input identity, channel, grant and confirmation flags. */
export function parsePreparation(value: unknown, execution = false): Preparation {
 const v = object(value);
 if (v.operation === 'create_plan_draft') {
  // Legacy implicit plan/candidate refs remain refused; this path requires authorized IDs.
  if (!Array.isArray(v.placements) || !v.placements.length || !v.placements.every(p=>p && typeof p==='object' && 'candidateId' in p)) fail('DRAFT_IMPORT_UNSUPPORTED');
  only(v,['operation','scope','name','active','placements',...(execution ? ['authorizationId'] : [])]);
  const s=object(v.scope);only(s,['tripId','requestId','expectedVersion']);
  const scope={tripId:uuid(s.tripId),requestId:text(s.requestId,128),expectedVersion:text(s.expectedVersion,256)};
  if(execution) uuid(v.authorizationId);
  if(v.active!==false || v.placements.length>100) fail('INVALID_INPUT');
  const placements=v.placements.map(entry=>{
   const p=object(entry);only(p,['candidateId','day','start','end']);
   if(!Number.isInteger(p.day) || Number(p.day)<0 || Number(p.day)>9999) fail('INVALID_INPUT');
   const start=text(p.start,5),end=text(p.end,5),time=/^([01][0-9]|2[0-3]):[0-5][0-9]$/;
   if(!time.test(start) || !time.test(end) || start>=end) fail('INVALID_INPUT');
   return {candidateId:uuid(p.candidateId),day:Number(p.day),start,end};
  });
  return {operation:'create_plan_draft',scope,name:text(v.name,80),active:false,placements};
 }
 if (!['add_candidates','undo_action'].includes(String(v.operation))) fail('INVALID_INPUT');
 only(v, ['operation','scope',...(v.operation === 'add_candidates' ? ['candidates','selectedRefs'] : ['batchId','receiptId']),...(execution ? ['authorizationId'] : [])]);
 const s = object(v.scope); only(s, ['tripId','requestId','expectedVersion']);
 const scope = { tripId: uuid(s.tripId), requestId: text(s.requestId,128), expectedVersion: text(s.expectedVersion,256) };
 if (execution) uuid(v.authorizationId);
 if (v.operation === 'undo_action') return { operation: v.operation, scope, batchId: uuid(v.batchId), receiptId: uuid(v.receiptId) };
 if (!Array.isArray(v.candidates) || !v.candidates.length || v.candidates.length>100 || !Array.isArray(v.selectedRefs) || v.selectedRefs.length>100) return fail('INVALID_INPUT');
 const candidates = v.candidates.map(entry => {
  const c = object(entry); only(c,['clientRef','name','category','mapIds']);
  let mapIds: Record<string,string> | undefined;
  if (c.mapIds !== undefined) { const ids=object(c.mapIds);only(ids,['google','naver','kakao','osm']);mapIds=Object.fromEntries(Object.entries(ids).map(([k,v])=>[k,text(v,256)])); }
  return { clientRef: text(c.clientRef,128), name: text(c.name,500), category: text(c.category,64), ...(mapIds ? {mapIds} : {}) };
 });
 const selectedRefs = v.selectedRefs.map(ref=>text(ref,128));
 if (new Set(candidates.map(c=>c.clientRef)).size!==candidates.length || new Set(selectedRefs).size!==selectedRefs.length || selectedRefs.some(ref=>!candidates.some(c=>c.clientRef===ref))) fail('INVALID_INPUT');
 return { operation:'add_candidates',scope,candidates,selectedRefs };
}
function identity(i: Preparation) { return {...i,scope:{tripId:i.scope.tripId,requestId:i.scope.requestId}}; }
function request(i: Preparation, obtainedOn: string): ImportRequest {
 return { schema_version:'1.0',request_id:i.scope.requestId,mode:'preview',target:{type:'trip',id:i.scope.tripId},items:i.operation==='add_candidates' ? i.candidates.map(c=>({ client_ref:c.clientRef,kind:'candidate',payload:{name_zh:c.name,category:c.category,...(c.mapIds ? {map_ids:c.mapIds} : {})},sources:[{platform:'ai',visibility:'trip',field:'name_zh',status:'unconfirmed',obtained_on:obtainedOn}],depends_on:[] })) : [] };
}
/** Version is a fresh import snapshot token (string), not Trip.version. */
export class InternalOperations {
 private ctx: RequestContext; private client: ImportClient;
 constructor(ctx: RequestContext, client: ImportClient) { this.ctx=ctx;this.client=client; }
 private async auth(tripId: string) {
  if (this.ctx.channel==='mcp') fail('MCP_GRANT_REQUIRED');
  // Maintenance and identity supplied in JSON never augment ordinary planning rights.
  const ctx={...this.ctx,maintenance:undefined};
  await authorizeTripAction(ctx,tripId,'ai_add');
  await authorizeTripAction(ctx,tripId,'edit_places');
  const access=await importRpc<{actorMemberId:string;canWrite:boolean}>(this.client,'app_import_access',{p_trip:tripId});
  if (access.actorMemberId!==this.ctx.memberId || !access.canWrite) fail('FORBIDDEN');
 }
 private service(tripId: string, authorizationId?: string, onReplay?: (replayed:boolean)=>void) {
  const repository = new SupabaseImportRepository(this.client,{type:'trip',id:tripId});
  if (authorizationId) repository.apply=async(input:ApplyInput)=>{const r=await importRpc<{result:Receipt;replayed:boolean}>(this.client,'ai_ops_p4b2_execute',{p_trip:tripId,p_id:authorizationId,p_input:input});onReplay?.(r.replayed);return r.result;};
  return { repository, service: new ImportService(repository,new SupabaseImportAuthorizer(this.client,this.ctx.memberId),{now:this.ctx.now},{next:randomUUID}) };
 }
 async version(tripId: string) {
  await this.auth(uuid(tripId));
  const snapshot=await importRpc<{version:string}>(this.client,'app_import_read',{p_trip:tripId});
  await this.auth(tripId); return snapshot.version;
 }
 async prepare(value: unknown) {
  if(this.ctx.channel==='mcp') fail('MCP_GRANT_REQUIRED');
  const i=parsePreparation(value),tripId=i.scope.tripId;await this.auth(tripId);
  if(i.operation==='create_plan_draft') {
   const c=await importRpc<{id:string;expires_at:string;preview:unknown}>(this.client,'ai_ops_p4b3_draft',{p_trip:tripId,p_action:'prepare',p_body:i});
   await this.auth(tripId);
   return {authorizationId:c.id,tripId,operation:i.operation,expiresAt:c.expires_at,selectedRefs:[],draftPreview:c.preview};
  }
  const {service,repository}=this.service(tripId),actor={id:this.ctx.memberId};
  const version=await this.version(tripId);
  if(version!==i.scope.expectedVersion) fail('RECONFIRM_REQUIRED');
  const body: Confirmation['body']={operation:i.operation,requestId:i.scope.requestId,version,content:i,identity:identity(i)};
  if (i.operation==='add_candidates') {
   const preview=await service.preview(actor,JSON.stringify(request(i,this.ctx.now().slice(0,10))));
   if(preview.items.some(r=>i.selectedRefs.includes(r.item.client_ref) && r.targetId && r.classification!=='DUPLICATE')) fail('CANDIDATE_UPDATE_UNSUPPORTED');
   if(preview.items.some(r=>i.selectedRefs.includes(r.item.client_ref) && ['REJECTED','CONFLICT'].includes(r.classification))) fail('CANDIDATE_INVALID');
   await importRpc(this.client,'app_import_prepare',{p_trip:tripId,p_preview:preview});
   body.preview=preview;body.selection=i.selectedRefs;
  } else {
   if(i.batchId!==i.receiptId) fail('INVALID_RECEIPT');
   const receipt=await repository.batch(actor,{type:'trip',id:tripId},i.batchId);
   if(!receipt || receipt.actorId!==actor.id) fail('BATCH_FORBIDDEN');
   body.receipt=receipt;body.batchId=i.batchId;body.receiptId=i.receiptId;
   body.undo=await importRpc<UndoPlan>(this.client,'ai_ops_p4b2_undo_preview',{p_trip:tripId,p_batch:i.batchId});
  }
  const c=await importRpc<Confirmation>(this.client,'ai_ops_p4b2_confirmation',{p_trip:tripId,p_action:'prepare',p_body:body});
  await this.auth(tripId);
  return { authorizationId:c.id,tripId,operation:i.operation,expiresAt:c.expires_at,selectedRefs:i.operation==='add_candidates' ? [...i.selectedRefs] : [],
   ...(body.preview ? {items:body.preview.items.map(r=>({clientRef:r.item.client_ref,name:String(r.item.payload.name_zh),classification:r.classification,selected:i.operation==='add_candidates' && i.selectedRefs.includes(r.item.client_ref)}))} : {}),
   ...(body.undo ? {undo:undoSummary(body.undo)} : {}) };
 }
 /** Only a trusted App user event or explicit synthetic driver calls confirm. No tool-input boolean. */
 async confirm(tripId: string, authorizationId: string) {
  await this.auth(uuid(tripId));uuid(authorizationId);
  try { await importRpc(this.client,'ai_ops_p4b2_confirmation',{p_trip:tripId,p_action:'confirm',p_id:authorizationId}); }
  catch(e) {
   if(!(e instanceof Error) || e.message!=='CONFIRMATION_REQUIRED') throw e;
   try { await importRpc(this.client,'ai_ops_p4b3_draft',{p_trip:tripId,p_action:'confirm',p_id:authorizationId}); }
   catch(draftError) {
    // The old installation must retain its missing-confirmation refusal without the experiment.
    if(draftError instanceof Error && /function public\.ai_ops_p4b3_draft.*does not exist|Could not find the function public\.ai_ops_p4b3_draft/.test(draftError.message)) throw e;
    throw draftError;
   }
  }
  await this.auth(tripId);return {authorizationId};
 }
 /** Full receipt stays internal for exact replay comparison; App adapter returns only .data. */
 async execute(value: unknown): Promise<{data:OperationResult;fullReceipt?:Receipt}> {
  if(this.ctx.channel==='mcp') fail('MCP_GRANT_REQUIRED');
  const i=parsePreparation(value,true),tripId=i.scope.tripId,authorizationId=uuid(object(value).authorizationId);
  await this.auth(tripId);
  if(i.operation==='create_plan_draft') {
   const r=await importRpc<{result:Receipt;replayed:boolean}>(this.client,'ai_ops_p4b3_draft',{p_trip:tripId,p_action:'execute',p_id:authorizationId,p_body:i});
   await this.auth(tripId);
   return {data:{replayed:r.replayed,receipt:receiptSummary(r.result)},fullReceipt:r.result};
  }
  const c=await importRpc<Confirmation>(this.client,'ai_ops_p4b2_confirmation',{p_trip:tripId,p_action:'read',p_id:authorizationId});
  if((c.result ? canonical(identity(i))!==canonical(c.content) : canonical(i)!==canonical(c.body.content)) || c.trip!==tripId || c.operation!==i.operation || c.request_id!==i.scope.requestId) fail('CONFIRMATION_SCOPE_CHANGED');
  if(!c.confirmed) fail('CONFIRMATION_REQUIRED');
  if(!c.result && Date.parse(c.expires_at)<=Date.parse(this.ctx.now())) fail('RECONFIRM_REQUIRED');
  let replayed=!!c.result;
  if(i.operation==='add_candidates') {
   if(!c.body.preview) fail('CONFIRMATION_REQUIRED');
   // Always re-run ImportService authorization/read, even for an expired successful confirmation.
   let applied=false;
   const {service}=this.service(tripId,authorizationId,v=>{applied=true;replayed=v;});
   const receipt=await service.apply({id:this.ctx.memberId},c.body.preview,i.selectedRefs,c.body.preview.hash);
   if(!applied) replayed=true;
   if(c.result && canonical(receipt)!==canonical(c.result)) fail('RECEIPT_CHANGED');
   await this.auth(tripId);
   return {data:{replayed,receipt:receiptSummary(receipt)},fullReceipt:receipt};
  }
  const undo=await importRpc<{result:UndoPlan;replayed:boolean}>(this.client,'ai_ops_p4b2_execute',{p_trip:tripId,p_id:authorizationId});
  await this.auth(tripId);return {data:{replayed:undo.replayed,undo:undoSummary(undo.result)}};
 }
 async listActivity(value: unknown) {
  if(this.ctx.channel==='mcp') fail('MCP_GRANT_REQUIRED');
  const i=object(value);only(i,['operation','tripId','onlyOwnUndoableImportBatches']);
  if(i.operation!=='list_activity' || i.onlyOwnUndoableImportBatches!==true) fail('INVALID_INPUT');
  const tripId=uuid(i.tripId);await this.auth(tripId);
  const history=await this.service(tripId).repository.history({id:this.ctx.memberId},{type:'trip',id:tripId});
  if(history.length>100) fail('DATA_UNAVAILABLE');
  const items=[];
  for(const r of history) {
   if(r.actorId!==this.ctx.memberId || r.target.type!=='trip' || r.target.id!==tripId) fail('BATCH_FORBIDDEN');
   const u=await importRpc<UndoPlan>(this.client,'ai_ops_p4b2_undo_preview',{p_trip:tripId,p_batch:r.batchId});
   if(u.undoableIds.length || u.protectedRows.length) items.push({batchId:r.batchId,receiptId:r.batchId,requestId:r.requestId,undoableCount:u.undoableIds.length,protectedCount:u.protectedRows.length});
  }
  await this.auth(tripId);return {items};
 }
}
