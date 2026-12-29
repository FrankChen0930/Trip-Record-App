import { captureSessionOperation, type SessionOperation } from '../auth/sessionBoundary.ts';
import { defaultMembershipClient, type MembershipRpcClient } from '../invitations/errors.ts';
import type { ItemValue, Kind, Snapshot, SharedItem } from './model.ts';
export interface TidyRow {kind:Kind;source_id:string;summary:Record<string,string>;status:'pending';token:string}
export interface TidyPreview {rows:TidyRow[];token:string}
export interface SharedProposal {participants:Snapshot['participants'];id:string;tripId:string;status:'pending'|'applied'|'cancelled';before:SharedItem;value:ItemValue;expiresAt:string;result:unknown}
const messages:Record<string,string> = {
 MATES_PROPOSAL_EXPIRED:'提案已取消或過期，請重新提出。',MATES_FORBIDDEN:'你已無此旅程的參與資格，請返回旅程列表。',MATES_CONFLICT:'資料已在預覽後變更，請重新預覽。',
 MATES_SOURCE_EDIT_REQUIRED:'請在原航班或住宿更新行程資訊；此處可調整狀態與負責人。',
 MATES_ASSIGNEE:'負責人必須是目前旅伴。',MATES_PUBLIC_URL_REQUIRED:'請使用公開飯店介紹或地圖連結；不可包含私人訂單或存取參數。',
 MATES_PRIVATE_OR_INVALID:'摘要不可包含個資、私人訂單或憑證；請只填公開行程資訊。',MATES_INVALID:'請檢查日期、時區與必填欄位。',
 MATES_REPLAY_MISMATCH:'此確認已使用，請重新預覽。',INVITE_INVALID:'邀請無效。',INVITE_REVOKED:'邀請已撤銷。',INVITE_EXPIRED:'邀請已過期。',INVITE_FULL:'此單次邀請已使用，請索取新的連結。',GOOGLE_VERIFIED_REQUIRED:'請使用已驗證的 Google 帳號登入。',MEMBER_INACTIVE:'此帳號已停用。',
};
const failureCauses:Record<string,string> = {
 '42501':'權限不足，請重新確認旅程資格。',
 '57014':'整理等待逾時，請稍後查核並重試。',
 '55P03':'整理等待逾時，請稍後查核並重試。',
 '40P01':'資料同時被更新，請重新預覽。',
 '40001':'資料同時被更新，請重新預覽。',
 '42883':'整理功能版本尚未更新，請稍後重新載入。',
 PGRST202:'整理功能版本尚未更新，請稍後重新載入。',
 PGRST301:'登入已失效，請重新登入。',
};
export function createMatesApi(client:MembershipRpcClient) {
 async function rpc<T>(name:string,args:Record<string,unknown>,op=captureSessionOperation()):Promise<T> {
  const {data,error}=await op.run(()=>client.rpc(name,args));
  if(error) {
   // Whitelist symbolic messages and SQLSTATE only. Never display raw database
   // messages/details (they can contain source values, URLs or identifiers).
   const symbolic=error.message && Object.hasOwn(messages,error.message)?error.message:undefined;
   const state=error.code && /^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/.test(error.code)?error.code:undefined;
   const code=symbolic??state??'REQUEST_FAILED';
   const cause=symbolic?messages[symbolic]:failureCauses[state??'']
    ?? (state?.startsWith('23')?'資料完整性檢查未通過，請查核並重試。'
     :state?.startsWith('22')?'資料格式無效，請重新預覽。':'無法完成操作，請查核連線並重試。');
   throw Object.assign(new Error(`${cause}（${code}）`),{code});
  }
  return data as T;
 }
 return {
  tidyPreview:(trip:string,op:SessionOperation)=>rpc<TidyPreview>('app_mates_tidy_preview_v2',{p_trip:trip},op),
  tidy:(trip:string,preview:TidyPreview,request:string,op:SessionOperation)=>rpc<{item_ids:string[]}>('app_mates_tidy',{p_trip:trip,p_preview:{token:preview.token},p_request:request},op),
  shared:(trip:string,op:SessionOperation)=>rpc<Pick<Snapshot,'participants'|'planner'|'items'>>('app_mates_shared_summary',{p_trip:trip},op),
  propose:(trip:string,id:string,version:number,request:string,patch:Partial<ItemValue>,op:SessionOperation)=>rpc<{id:string;status:string}>('app_mates_propose',{p_trip:trip,p_id:id,p_version:version,p_request:request,p_patch:patch},op),
  proposal:(trip:string,id:string,action:'read'|'confirm'|'cancel',op:SessionOperation)=>rpc<SharedProposal>('app_mates_proposal',{p_trip:trip,p_id:id,p_action:action},op),
  read:(trip:string)=>rpc<Snapshot>('app_mates_read',{p_trip:trip}),
  write:(trip:string,id:string|null,version:number,request:string,origin:'manual'|'paste',value:ItemValue,op:SessionOperation)=>rpc('app_mates_write',{p_trip:trip,p_id:id,p_version:version,p_request:request,p_origin:origin,p_value:value,p_confirm:true},op),
  share:(trip:string,kind:Kind,source:string,request:string,summary:Record<string,string>,op:SessionOperation)=>rpc('app_mates_share',{p_trip:trip,p_kind:kind,p_source:source,p_request:request,p_summary:summary},op),
  planner:(trip:string,member:string|null,version:number,request:string,op:SessionOperation)=>rpc('app_mates_planner',{p_trip:trip,p_member:member,p_version:version,p_request:request},op),
  undo:(trip:string,history:string,request:string,op:SessionOperation)=>rpc('app_mates_undo',{p_trip:trip,p_history:history,p_request:request},op),
  invite:(trip:string,op:SessionOperation)=>rpc<{id:string;token:string}>('app_mates_invite',{p_trip:trip},op),
  revoke:(id:string,op:SessionOperation)=>rpc('app_mates_revoke_invite',{p_id:id},op),
  accept:(token:string,op:SessionOperation)=>rpc<{status:'joined'|'already_joined';memberId:string;tripId:string}>('app_mates_accept',{p_token:token},op),
 };
}
export const matesApi=createMatesApi(defaultMembershipClient);
