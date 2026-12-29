import { requireMember } from '../../../../../../lib/serverAuth.ts';
import { createRequestContext } from '../../../../../../lib/server/context.ts';
import { authorizeTripAction } from '../../../../../../lib/server/authorization.ts';
import { InternalOperations } from '../../../../../../lib/ai-ops/internal.ts';
import { importRpc } from '../../../../../../lib/import/supabase.ts';
import type { Preparation } from '../../../../../../lib/ai-ops/internal.ts';
import { checkRequest,json,boundedJson } from '../../../../../../lib/ai-connect/http.ts';
import { oauthConfig } from '../../../../../../lib/ai-connect/oauth.ts';
export const runtime='nodejs';
export const dynamic='force-dynamic';
async function handle(request: Request,params: Promise<{id:string}>) {
 let failureCode='AI_CONNECT_PROPOSAL_REQUEST_FAILED';
 try {
  const config=oauthConfig();checkRequest(request,config,request.method==='POST');
  if(process.env.AI_CONNECT_WRITES_ENABLED!=='true') return json({error:'WRITE_TOOLS_DISABLED'},403);
  const {id}=await params;
  const auth=await requireMember(request),ctx=await createRequestContext(request,{authenticate:async()=>auth});
  failureCode='AI_CONNECT_PROPOSAL_READ_FAILED';
  const unified=await auth.client.rpc('ai_unified_operation',{p_action:'read',p_id:id});
  if(!unified.error && unified.data) {
   if(request.method==='GET') return json({...unified.data,unified:true,tripId:unified.data.operation==='create_trip'?undefined:unified.data.tripId});
   const body=await boundedJson(request);
   if(Object.keys(body).length) return json({error:'INVALID_INPUT'},400);
   const result=await importRpc(auth.client,'ai_unified_operation',{p_action:'confirm',p_id:id});
   return json({ok:true,data:result});
  }
  const stage1=await auth.client.rpc('ai_create_proposal',{p_action:'read',p_id:id});
  if(!stage1.error && stage1.data) {
   if(request.method==='GET') return json(stage1.data);
   const body=await boundedJson(request);
   if(Object.keys(body).some(k=>!['hash','version','groupId','expenseConfirmation'].includes(k)) || typeof body.hash!=='string' || !Number.isInteger(body.version)) return json({error:'RECONFIRM_REQUIRED'},409);
   const result=await importRpc(auth.client,'ai_create_proposal',{p_action:'confirm',p_id:id,p_hash:body.hash,p_version:body.version,p_group:body.groupId??null,...(stage1.data.operation==='add_expense'?{p_expense_confirmation:body.expenseConfirmation??null}:{})});
   return json(result);
  }

  const proposal=await importRpc<{trip_id:string;content:Preparation;preview:unknown}>(auth.client,'ai_connect_proposal',{p_action:'read',p_id:id});
  failureCode='AI_CONNECT_PROPOSAL_AUTHORIZATION_FAILED';
  await authorizeTripAction(ctx,proposal.trip_id,'ai_add');
  const service=new InternalOperations(ctx,auth.client);
  if(request.method==='GET') return json({tripId:proposal.trip_id,content:proposal.content,preview:proposal.preview});
  // Content comes exclusively from the stored proposal, never the HTTP body.
  failureCode='AI_CONNECT_PROPOSAL_CONFIRM_FAILED';
  await service.confirm(proposal.trip_id,id);
  failureCode='AI_CONNECT_PROPOSAL_EXECUTE_FAILED';
  const result=await service.execute({...proposal.content,authorizationId:id});
  return json({ok:true,data:result.data});
 } catch {
  // Fixed stage codes only: never log errors, tokens, proposal content or identities.
  console.error(failureCode);
  return json({error:'PROPOSAL_REFUSED'},403);
 }
}
export async function GET(request: Request,context:{params:Promise<{id:string}>}) {return handle(request,context.params);}
export const POST=GET;
