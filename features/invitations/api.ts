import type { ApplicationStatus, InviteMode, InviteTarget } from '../../lib/authz/types.ts';
import { defaultMembershipClient, membershipRpc, type MembershipRpcClient } from './errors.ts';
export interface CreateInvitation {
  target: InviteTarget;
  mode?: InviteMode;
  expiresAt?: string;
  maxUses?: number;
  note?: string;
  boundEmail?: string;
  bindingMemberId?: string;
  confirmPrivilegedBinding?: boolean;
  /** Organizer invitations must name a visible active member, and use review/email_bound. */
  existingMemberId?: string;
}
/** Token is returned ONCE. Callers must not log, persist in analytics, or cache this response. */
export interface CreatedInvitation { id: string; token: string }
export interface InvitationPreview { targetType: InviteTarget['type']; mode: InviteMode; expiresAt: string; available: boolean }
export type JoinResult = { status: 'joined' | 'already_joined'; memberId: string };
export type ApplicationResult = { status: ApplicationStatus; applicationId: string };
export type AcceptResult = JoinResult | ApplicationResult;
export type ApproveResult = JoinResult;
export type BatchApproval = { id: string; ok: true; result: ApproveResult } | { id: string; ok: false; error: string };
export interface ApplicationSummary { id: string; status: ApplicationStatus; nickname: string | null; masked_email: string | null; created_at: string; decided_at: string | null }
export interface InvitationSummary { id: string; targetType: InviteTarget['type']; groupId: string; tripId: string | null; mode: InviteMode; expiresAt: string; maxUses: number; usedCount: number; revokedAt: string | null; createdAt: string }
export interface OwnApplication { id: string; invitation_id: string; status: ApplicationStatus; created_at: string; decided_at: string | null }
export function createInvitationsApi(client: MembershipRpcClient) {
  return {
    list: () => membershipRpc<InvitationSummary[]>(client, 'app_list_invitations'),
    myApplications: () => membershipRpc<OwnApplication[]>(client, 'app_my_applications'),
    create: (input: CreateInvitation) => membershipRpc<CreatedInvitation>(client, 'app_create_invitation', {
      p_target: input.target, p_mode: input.mode ?? 'review', p_expires_at: input.expiresAt ?? null,
      p_max_uses: input.maxUses ?? null, p_note: input.note ?? null, p_bound_email: input.boundEmail ?? null,
      p_binding_member_id: input.bindingMemberId ?? null, p_existing_member_id: input.existingMemberId ?? null,
      p_confirm_privileged_binding: input.confirmPrivilegedBinding ?? false,
    }),
    preview: (token: string) => membershipRpc<InvitationPreview>(client, 'app_preview_invitation', { p_token: token }),
    /** Explicit user acceptance only; never call from preview/render effects. */
    accept: (token: string) => membershipRpc<AcceptResult>(client, 'app_accept_invitation', { p_token: token }),
    approve: (id: string) => membershipRpc<ApproveResult>(client, 'app_approve_application', { p_id: id }),
    reject: (id: string) => membershipRpc<null>(client, 'app_reject_application', { p_id: id }),
    batchApprove: (ids: readonly string[]) => membershipRpc<BatchApproval[]>(client, 'app_batch_approve_applications', { p_ids: [...ids] }),
    revoke: (id: string) => membershipRpc<null>(client, 'app_revoke_invitation', { p_id: id }),
    applications: (invitationId: string) => membershipRpc<ApplicationSummary[]>(client, 'app_list_invite_applications', { p_invitation: invitationId }),
    withdraw: (id: string) => membershipRpc<null>(client, 'app_withdraw_application', { p_id: id }),
  };
}
export const invitationsApi = createInvitationsApi(defaultMembershipClient);
