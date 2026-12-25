import { captureSessionOperation } from '../auth/sessionBoundary.ts';
/** RPC errors are symbolic. Never show database details, tokens or email in UI/errors. */
export const RPC_MESSAGES = {
  AUTH_REQUIRED: '請先登入。',
  MEMBER_INACTIVE: '目前帳號尚未啟用或已停用。',
  GOOGLE_VERIFIED_REQUIRED: '請使用已驗證的 Google 帳號登入。',
  INVITE_INVALID: '邀請連結無效。',
  INVITE_EXPIRED: '邀請已過期，請聯絡管理員重新發送。',
  INVITE_REVOKED: '此邀請已撤銷。',
  INVITE_FULL: '邀請名額已滿。',
  WRONG_EMAIL: '請使用邀請指定的 Google 帳號。',
  INVITE_FORBIDDEN: '你沒有管理此邀請的權限。',
  OWNER_REQUIRED: '此操作僅限平台擁有者。',
  ORGANIZER_REQUIRED: '此操作僅限旅程主辦人。',
  TRIP_FORBIDDEN: '你沒有修改此旅程的權限。',
  EXISTING_MEMBER_REQUIRED: '此邀請僅限指定的既有成員。',
  ACTIVE_BOUND_MEMBER_REQUIRED: '請先完成成員帳號綁定並確認帳號已啟用。',
  BINDING_CONFLICT: '成員身分已綁定其他帳號，請聯絡管理員。',
  TARGET_INVALID: '邀請目標已變更，請聯絡管理員。',
  APPLICATION_NOT_PENDING: '申請已處理，請重新整理。',
  INVITATION_REQUIRED: '請透過指定邀請綁定成員身分。',
  INVALID_INPUT: '輸入資料不完整或格式錯誤。',
  TRIP_VERSION_CONFLICT: '旅程已被其他人更新，請重新整理後再試。',
  TRIP_LIFECYCLE_LOCKED: '此旅程已完成或封存，無法修改內容。',
  REQUEST_FAILED: '操作失敗，請稍後重試。',
} as const;
export type MembershipErrorCode = keyof typeof RPC_MESSAGES;
export interface RpcError { code?: string; message?: string }
export function membershipErrorCode(error: RpcError): MembershipErrorCode {
  if (error.message && Object.hasOwn(RPC_MESSAGES, error.message)) return error.message as MembershipErrorCode;
  if (error.code === '42501') return 'INVITE_FORBIDDEN';
  if (error.code === '22P02' || error.code === '23514') return 'INVALID_INPUT';
  return 'REQUEST_FAILED';
}
export function membershipErrorMessage(error: RpcError): string {
  return RPC_MESSAGES[membershipErrorCode(error)];
}
export class MembershipApiError extends Error {
  readonly code: MembershipErrorCode;
  constructor(error: RpcError) {
    super(membershipErrorMessage(error));
    this.name = 'MembershipApiError';
    this.code = membershipErrorCode(error);
  }
}
export interface MembershipRpcClient {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: RpcError | null }>;
}
export async function membershipRpc<T>(client: MembershipRpcClient, name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new MembershipApiError(error);
  return data as T;
}
/** Lazy load avoids creating a client or loading environment values during pure tests. */
export const defaultMembershipClient: MembershipRpcClient = {
  async rpc(name, args) {
    const operation = captureSessionOperation();
    const { supabase } = await operation.run(() => import('../../lib/supabase/client'));
    return operation.run(() => supabase.rpc(name, args));
  },
};
