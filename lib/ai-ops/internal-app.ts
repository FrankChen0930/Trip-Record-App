/** Server-only, local synthetic App entry. This module registers no HTTP/MCP endpoints. */
import { requireMember, AccessError } from '../serverAuth.ts';
import { createRequestContext } from '../server/context.ts';
import { localImportEnabled } from '../import/supabase.ts';
import { InternalOperations } from './internal.ts';
import { ServerDataError } from '../server/errors.ts';
const codes = new Set(['LEGACY_DRAFT_UNAVAILABLE','PLAN_LIMIT','DATE_OUT_OF_RANGE','DRAFT_INVALID_STOP','DRAFT_TIME_CONFLICT','DRAFT_CANDIDATE_FORBIDDEN','DRAFT_SETTINGS_UNAVAILABLE','IDEMPOTENCY_CONTENT_CONFLICT','CANDIDATE_UPDATE_UNSUPPORTED','CANDIDATE_INVALID','INVALID_INPUT','DRAFT_IMPORT_UNSUPPORTED','RECONFIRM_REQUIRED','CONFIRMATION_REQUIRED','CONFIRMATION_SCOPE_CHANGED','INVALID_RECEIPT','BATCH_FORBIDDEN','RECEIPT_CHANGED','MCP_GRANT_REQUIRED','FORBIDDEN','NOT_FOUND','MEMBER_REQUIRED','AUTH_REQUIRED','INVALID_SESSION','INVALID_ID','AUTHORIZATION_UNAVAILABLE']);
export async function executeAppInternal(request: Request, action: 'prepare'|'confirm'|'execute'|'list_activity'|'version', input: unknown, channel: 'human'|'mcp') {
 if(channel==='mcp') return {ok:false as const,error:{code:'MCP_GRANT_REQUIRED',status:403}};
 if(!localImportEnabled()) return {ok:false as const,error:{code:'WRITE_TOOLS_DISABLED',status:403}};
 try {
  const auth=await requireMember(request),ctx=await createRequestContext(request,{authenticate:async()=>auth,channel});
  const service=new InternalOperations(ctx,auth.client);
  let data:unknown;
  if(action==='execute') data=(await service.execute(input)).data;
  else if(action==='prepare') data=await service.prepare(input);
  else if(action==='list_activity') data=await service.listActivity(input);
  else {
   if(!input || typeof input!=='object' || Array.isArray(input)) throw new ServerDataError('INVALID_INPUT',400);
   const v=input as Record<string,unknown>;
   if(Object.keys(v).some(k=>!['tripId',...(action==='confirm'?['authorizationId']:[])].includes(k)) || typeof v.tripId!=='string' || (action==='confirm' && typeof v.authorizationId!=='string')) throw new ServerDataError('INVALID_INPUT',400);
   data=action==='confirm'?await service.confirm(v.tripId,v.authorizationId as string):{version:await service.version(v.tripId)};
  }
  return {ok:true as const,data};
 } catch(e) {
  const code=e instanceof ServerDataError?e.code:e instanceof Error?e.message:'';
  const known=codes.has(code);
  return {ok:false as const,error:{code:known?code:'DATA_UNAVAILABLE',status:known?(e instanceof ServerDataError || e instanceof AccessError?e.status:403):503}};
 }
}
