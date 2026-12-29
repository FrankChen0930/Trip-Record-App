import { tier2Operations } from './unified-input.ts';
import { SharedOperations } from '../ai-ops/shared.ts';
import { parseProposal, requiredScopes, type ProposalOperation } from './create-input.ts';
import { authorizeTripAction } from '../server/authorization.ts';
import { randomUUID } from 'node:crypto';
import { executeRead } from '../ai-ops/service.ts';
import { readOperations } from '../ai-ops/contracts.ts';
import { InternalOperations, parsePreparation } from '../ai-ops/internal.ts';
import type { ConnectionResolver, ReadConnection } from './handler.ts';
import { boundedJson, checkRequest, json } from './http-common.ts';
import { OAuthError, oauthConfig, operations, supportedProposals } from './oauth.ts';
import { importRpc } from '../import/supabase.ts';
const safeCodes=new Set(['WRITE_TOOLS_DISABLED','MATES_INVALID','MATES_FORBIDDEN','MATES_CONFLICT','MATES_ASSIGNEE','MATES_PRIVATE_OR_INVALID','MATES_PUBLIC_URL_REQUIRED','MATES_REPLAY_MISMATCH','MATES_PROPOSAL_EXPIRED','LEGACY_DRAFT_UNAVAILABLE','RECONFIRM_REQUIRED','CONFIRMATION_REQUIRED','CONFIRMATION_SCOPE_CHANGED','IDEMPOTENCY_CONTENT_CONFLICT','PROPOSAL_REFUSED','PROPOSAL_CONFLICT','PLAN_LIMIT','DATE_OUT_OF_RANGE','DRAFT_INVALID_STOP','DRAFT_TIME_CONFLICT','DRAFT_CANDIDATE_FORBIDDEN','DRAFT_SETTINGS_UNAVAILABLE','CANDIDATE_INVALID','CANDIDATE_UPDATE_UNSUPPORTED','DRAFT_IMPORT_UNSUPPORTED','INVALID_INPUT','INVALID_ID','INVALID_RECEIPT','BATCH_FORBIDDEN','RECEIPT_CHANGED','FORBIDDEN','NOT_FOUND','MEMBER_REQUIRED','AUTHORIZATION_UNAVAILABLE']);
export function operationError(error: unknown) {
 if(error instanceof OAuthError) return {code:error.code,status:error.status};
 const code=error instanceof Error?error.message:'';
 const matesStatus:Record<string,number>={MATES_CONFLICT:409,MATES_REPLAY_MISMATCH:409,MATES_PROPOSAL_EXPIRED:409,MATES_INVALID:400,MATES_PRIVATE_OR_INVALID:400,MATES_PUBLIC_URL_REQUIRED:400,MATES_ASSIGNEE:400,MATES_SOURCE_EDIT_REQUIRED:400,MATES_FORBIDDEN:403};
 if(['VERSION_CONFLICT','UNDO_CONFLICT','UNDO_REFUSED','TRAVEL_VERSION_CONFLICT','IDEMPOTENCY_CONTENT_CONFLICT'].includes(code))return {code,status:409};
 if(code==='CONNECTION_CHANGED' || code==='CONNECTION_REQUIRED')return {code:'invalid_token',status:401};
 if(code==='NOT_FOUND')return {code,status:404};
 if(['RECONFIRM_REQUIRED','PROPOSAL_CONFLICT','DRAFT_TIME_CONFLICT','PLAN_LIMIT'].includes(code))return {code,status:409};
 if(['AUTHORIZATION_UNAVAILABLE','DATA_UNAVAILABLE'].includes(code))return {code,status:503};
 if(Object.hasOwn(matesStatus,code))return {code,status:matesStatus[code]};
 if(['INVALID_INPUT','INVALID_ID','CANDIDATE_INVALID','DRAFT_INVALID_STOP','DATE_OUT_OF_RANGE'].includes(code))return {code,status:400};
 if(['NO_ELIGIBLE_GROUP','TRIP_FORBIDDEN','TRAVEL_FORBIDDEN'].includes(code))return {code,status:403};
 if(['TRAVEL_MEMBERS_REQUIRED','TRAVEL_INVALID_MEMBER','TRAVEL_INVALID_FIELDS'].includes(code))return {code,status:400};
 return safeCodes.has(code)?{code,status:403}:{code:'OPERATION_REFUSED',status:503};
}
export async function authorizedConnection(request: Request,resolver: ConnectionResolver) {
 const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '');
 if (!token) throw new OAuthError('invalid_token',401);
 try {return await resolver.resolve(token[1]);}
 catch {throw new OAuthError('invalid_token',401);}
}
async function executeOperation(connection: ReadConnection,operation: unknown,input: unknown,origin: string) {
 if (typeof operation !== 'string' || !operations.includes(operation as typeof operations[number]) || !input || typeof input !== 'object' || Array.isArray(input)) throw new OAuthError('INVALID_INPUT');
 const i = input as Record<string,unknown>;
 if (Object.keys(i).some(k=>['operation','actor','userId','channel','grant','confirmed','authorizationId'].includes(k))) throw new OAuthError('INVALID_INPUT');
 if(Object.hasOwn(i,'memberId') && !['assign_owner','set_planner'].includes(operation)) throw new OAuthError('INVALID_INPUT');
 if (connection.grant.write_mode==='read_only' && (operation==='undo_action' || operation==='propose_shared_update' || operation==='add_expense' || (tier2Operations as readonly string[]).includes(operation))) throw new OAuthError('FORBIDDEN',403);
 if (!(connection.grant.operations ?? ['list_trips']).includes(operation)) throw new OAuthError('FORBIDDEN',403);
 const creating=operation==='create_trip';
 const tripId = operation === 'list_trips' ? undefined : typeof i.scope === 'object' && i.scope ? (i.scope as Record<string,unknown>).tripId : i.tripId;
 if (!creating && operation !== 'list_trips' && (typeof tripId !== 'string' || (!connection.grant.trip_ids.includes(tripId) && !['undo_operation','list_activity'].includes(operation)))) throw new OAuthError('NOT_FOUND',404);
 if(operation==='list_activity' && connection.grant.unified_activity!==true && !connection.grant.trip_ids.includes(tripId as string)) throw new OAuthError('NOT_FOUND',404);
 if(connection.grant.write_mode && ((tier2Operations as readonly string[]).includes(operation) || (operation==='list_activity' && connection.grant.unified_activity===true && !i.onlyOwnUndoableImportBatches))) {
  if(!connection.client) throw new OAuthError('AUTHORIZATION_UNAVAILABLE',503);
  if(operation==='list_activity') {
   if(connection.grant.trip_ids.includes(tripId as string)) await authorizeTripAction(connection.context,tripId as string,'read_summary');
   return {ok:true as const,data:await importRpc(connection.client,'ai_unified_activity',{p_grant:connection.grant.id,p_trip:tripId})};
  }
  if(process.env.AI_CONNECT_WRITES_ENABLED!=='true') throw new OAuthError('WRITE_TOOLS_DISABLED',403);
  if(!creating && (operation!=='undo_operation' || connection.grant.trip_ids.includes(tripId as string))) {
   const collaboration=['assign_owner','claim_owner','set_planner','set_booking_status','undo_operation'].includes(operation);
   await authorizeTripAction(connection.context,tripId as string,collaboration?'read_summary':'ai_add');
  }
  const r=await importRpc<Record<string,unknown>>(connection.client,'ai_unified_operation',{p_action:'execute',p_grant:connection.grant.id,p_operation:operation,p_input:i});
  return {ok:true as const,data:{...r,...(r.status==='pending'?{confirmationUrl:creating?`${origin}/ai-confirm/${r.authorizationId}`:`${origin}/trip/${tripId}/ai-confirm/${r.authorizationId}`}:{})}};
 }
 if(operation==='get_shared_summary' || operation==='propose_shared_update') {
  if(!connection.client)throw new OAuthError('AUTHORIZATION_UNAVAILABLE',503);
  await authorizeTripAction(connection.context,tripId as string,'read_summary');
  const shared=new SharedOperations(connection.client,connection.grant.id);
  if(operation==='get_shared_summary')return {ok:true as const,data:await shared.read(i)};
  if(process.env.AI_CONNECT_WRITES_ENABLED!=='true')throw new OAuthError('WRITE_TOOLS_DISABLED',403);
  const p=await shared.propose(i);
  return {ok:true as const,data:{status:p.status,proposalId:p.id,confirmationUrl:`${origin}/trip/${tripId}/shared-proposals/${p.id}`,...(p.result?{receipt:p.result}:{})}};
 }
 let result: unknown;
 if((supportedProposals as readonly string[]).includes(operation) && !['add_candidates','create_plan_draft'].includes(operation)) {
  if(process.env.AI_CONNECT_WRITES_ENABLED!=='true' || !connection.client) throw new OAuthError('WRITE_TOOLS_DISABLED',403);
  parseProposal(operation as ProposalOperation,i);
  if(requiredScopes(operation as ProposalOperation,i).some(s=>!connection.grant.operations?.includes(s))) throw new OAuthError('FORBIDDEN',403);
  if(!creating && (operation!=='undo_operation' || connection.grant.trip_ids.includes(tripId as string))) await authorizeTripAction(connection.context,tripId as string,'ai_add');
  const p=await importRpc<{id:string;result?:unknown}>(connection.client,'ai_create_proposal',{p_action:'prepare',p_grant:connection.grant.id,p_operation:operation,p_input:i});
  return {ok:true as const,data:{status:'pending',authorizationId:p.id,confirmationUrl:creating?`${origin}/ai-confirm/${p.id}`:`${origin}/trip/${tripId}/ai-confirm/${p.id}`,...(p.result?{receipt:p.result}:{})}};
 }
 if ((readOperations as readonly string[]).includes(operation)) {
  const r = await executeRead(connection.context,connection.port,{operation,...i});
  if (!r.ok) return r;
  if (operation === 'list_trips') {
   const data = r.data as {items:{id:string;availableOperations:unknown}[]};
   if (data.items.some(t=>!connection.grant.trip_ids.includes(t.id))) throw new OAuthError('FORBIDDEN',403);
   data.items.forEach(t=>{t.availableOperations=(t.availableOperations as string[]).filter(o=>(connection.grant.operations??['list_trips']).includes(o));});
  }
  result=r.data;
 } else {
  if (!connection.client || (operation !== 'list_activity' && process.env.AI_CONNECT_WRITES_ENABLED !== 'true')) throw new OAuthError('WRITE_TOOLS_DISABLED',403);
  const service = new InternalOperations(connection.context,connection.client);
  if (operation === 'list_activity') result=await service.listActivity({operation,...i});
  else {
   // Only prepare is reachable from a tool. No confirm/execute method is exposed here.
   const scope = i.scope as Record<string,unknown> | undefined;
   if (!scope || typeof tripId !== 'string') throw new OAuthError('INVALID_INPUT');
   await authorizeTripAction(connection.context,tripId,'ai_add');
   if(operation==='add_candidates' || operation==='create_plan_draft') parseProposal(operation,i);
   const prior=operation==='undo_action'?null:await importRpc<{id:string;preview:Record<string,unknown>;receipt?:unknown}|null>(connection.client,'ai_connect_find_proposal',{p_grant:connection.grant.id,p_trip:tripId,p_operation:operation,p_input:i});
   if(prior) return {ok:true as const,data:{...prior.preview,status:'pending',authorizationId:prior.id,confirmationUrl:`${origin}/trip/${tripId}/ai-confirm/${prior.id}`,...(prior.receipt?{receipt:prior.receipt}:{})}};
   const preparation = parsePreparation({operation,...i,scope:{...scope,expectedVersion:scope.expectedVersion ?? await service.version(tripId)}});
   const preview = await service.prepare(preparation);
   await importRpc(connection.client,'ai_connect_proposal',{p_action:'create',p_id:preview.authorizationId,p_grant:connection.grant.id,p_trip:tripId,p_operation:operation,p_content:preparation,p_preview:preview});
   result={...preview,status:'pending',confirmationUrl:`${origin}/trip/${tripId}/ai-confirm/${preview.authorizationId}`};
  }
 }
 return {ok:true as const,data:result};
}
/** Revalidate fresh facts after every result, including a refused read result. */
export async function runOperation(connection: ReadConnection,operation: unknown,input: unknown,origin: string) {
 const result = await executeOperation(connection,operation,input,origin);
 const data=result.ok?result.data as Record<string,unknown>:null;
 await connection.recheck(operation==='undo_operation' && data?.tripRemoved===true && typeof data.tripId==='string'?{removedTripId:data.tripId}:undefined);
 return result;
}
export function operationsHandler(resolver: ConnectionResolver) {
 return async (request: Request) => {
  const requestId = randomUUID();
  try {
   const config=oauthConfig();checkRequest(request,config);
   const c=await authorizedConnection(request,resolver);
   const body=await boundedJson(request);
   if(Object.keys(body).some(k=>!['operation','input'].includes(k))) throw new OAuthError('INVALID_INPUT');
   const result=await runOperation(c,body.operation,body.input,config.issuer);
   const response=json({...result,requestId},result.ok?200:result.error.status);response.headers.set('X-Request-ID',requestId);return response;
  } catch(e) {
   const error=operationError(e),status=error.status;
   const response=json({ok:false,error,requestId},status);
   if(status===401) response.headers.set('WWW-Authenticate',`Bearer resource_metadata="${process.env.AI_CONNECT_ORIGIN}/.well-known/oauth-protected-resource"`);
   response.headers.set('X-Request-ID',requestId);return response;
  }
 };
}
