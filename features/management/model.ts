import type { CurrentMembership } from '../memberships/api.ts';
import type { InvitationSummary } from '../invitations/api.ts';
export const STATUS_LABELS = { unbound: '未綁定', active: '使用中', suspended: '已停權', archived: '已封存' } as const;
export function canManage(member: CurrentMembership | null | undefined): boolean {
  return member?.status === 'active' && (member.platformRole === 'owner' || member.groups.some(g => g.role === 'admin'));
}
export function canManageGroup(member: CurrentMembership | null | undefined, groupId: string): boolean {
  return canManage(member) && (member?.platformRole === 'owner' || !!member?.groups.some(g => g.groupId === groupId && g.role === 'admin'));
}
export function invitationState(invite: InvitationSummary, now: number): string {
  return invite.revokedAt ? '已撤銷' : Date.parse(invite.expiresAt) <= now ? '已過期' : invite.usedCount >= invite.maxUses ? '已額滿' : '有效';
}
export function canRemoveGroupMember(member: CurrentMembership, groupId: string, target: string, role: string): boolean {
  return canManageGroup(member, groupId) && (member.platformRole === 'owner' || (target !== member.id && role === 'member'));
}
export const TARGET_LABELS = { group: '僅朋友圈', group_trip: '朋友圈及旅程', trip: '僅指定旅程' } as const;
export const MODE_LABELS = { quick: '快速', review: '審核', email_bound: '指定信箱' } as const;
/** Binding alone does not prove active: statuses of others must remain unknown. */
export function memberStatusLabel(member: { id: string; user_id: string | null }, current: CurrentMembership): string {
  if (member.id === current.id) return STATUS_LABELS[current.status];
  return member.user_id ? '狀態尚未提供' : STATUS_LABELS.unbound;
}
export function membershipFlag(value: string | undefined): boolean { return value === '1'; }
