import type { AuthzContext, Member } from './types.ts';
import { canManageGroup, type Decision } from './policy.ts';
/** Ordinary memberships only; admin appointment is a separate Owner action. */
export function canAddExistingGroupMember(c: AuthzContext, groupId: string, target: Member, visible: boolean, role = 'member'): Decision {
  const authority = canManageGroup(c, groupId);
  if (!authority.allow) return authority;
  if (role !== 'member' || target.id === c.member?.id || target.status !== 'active' || !target.accountId || (!visible && c.member?.platformRole !== 'owner')) return { allow: false, reason: 'active_bound_member_required' };
  return { allow: true, reason: 'allowed' };
}
