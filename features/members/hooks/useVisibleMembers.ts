import { rosterState } from '../rosterState';
import { useMemo } from 'react';
import { useMembers } from './useMembers';
import { useCurrentMember } from './useCurrentMember';
import { useGroupMembers } from '@/features/groups/hooks/useGroups';

// 身分組可見性（p9）：admin 看得到全部成員；一般成員只看得到「跟自己同身分組」的成員（含自己）；
// 未取得 session 成員資格看不到任何名冊。
export function useVisibleMembers() {
  const membersQuery = useMembers();
  const { data: members = [] } = membersQuery;
  const groupQuery = useGroupMembers();
  const { data: groupMembers = [] } = groupQuery;
  const { me, isAdmin } = useCurrentMember();

  const visible = useMemo(() => {
    if (isAdmin) return members;
    if (!me) return [];
    const myGroupIds = new Set(groupMembers.filter((gm) => gm.member_id === me.id).map((gm) => gm.group_id));
    const visibleIds = new Set(groupMembers.filter((gm) => myGroupIds.has(gm.group_id)).map((gm) => gm.member_id));
    visibleIds.add(me.id);
    return members.filter((m) => visibleIds.has(m.id));
  }, [members, groupMembers, me, isAdmin]);

  return { visible, me, isAdmin, ...rosterState([membersQuery, groupQuery]) };
}
