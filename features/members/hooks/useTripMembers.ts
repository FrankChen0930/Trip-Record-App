import { useQuery } from '@tanstack/react-query';
import { membershipEnabled, useMembership } from '@/features/management/hooks';
import { membershipsApi } from '@/features/memberships/api';
import type { Member } from '@/lib/types';
import { useMembers } from './useMembers';
import { useVisibleMembers } from './useVisibleMembers';
import { useGroupMembers } from '@/features/groups/hooks/useGroups';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { rosterState } from '../rosterState';

// 旅程範圍的成員名單（p9）：旅程掛在某身分組 → 只回該組成員（記帳的代墊/分攤、票券名單都用這份，
// 不再把全站成員都列出來）；旅程沒掛組（公開）→ 回操作者可見的成員。
// 不手動 memo（React Compiler 會處理；手動寫反而觸發 preserve-manual-memoization）。
function useLegacyTripMembers(tripId: string | undefined) {
  const tripQuery = useTrip(tripId);
  const { data: trip } = tripQuery;
  const membersQuery = useMembers();
  const { data: members = [] } = membersQuery;
  const groupQuery = useGroupMembers();
  const { data: groupMembers = [] } = groupQuery;
  const visibleQuery = useVisibleMembers();
  const { visible } = visibleQuery;
  const state = rosterState([tripQuery, membersQuery, groupQuery, visibleQuery]);

  if (trip?.group_id) {
    const groupId = trip.group_id;
    const ids = new Set(groupMembers.filter((gm) => gm.group_id === groupId).map((gm) => gm.member_id));
    return { data: state.isError ? [] : members.filter((m) => ids.has(m.id)), ...state, refetch: () => Promise.all([tripQuery.refetch(), membersQuery.refetch(), groupQuery.refetch()]) };
  }
  return { data: state.isError ? [] : visible, ...state, refetch: () => Promise.all([tripQuery.refetch(), membersQuery.refetch(), groupQuery.refetch()]) };
}

function usePhase1TripMembers(tripId: string | undefined) {
  const membership = useMembership();
  const query = useQuery({
    queryKey: ['phase1', membership.data?.id, 'companions', tripId],
    enabled: !!tripId && membership.data?.status === 'active', retry: false,
    queryFn: async (): Promise<Member[]> => (await membershipsApi.participants(tripId!)).map(p => ({
      id: p.member_id, nickname: p.nickname ?? '未命名成員', real_name: '', created_at: '',
    })),
  });
  return { ...query, ...rosterState([membership, query]), data: query.data ?? [] };
}
// Static feature flag; each implementation owns its hooks, without loading the legacy global roster in Phase 1.
export const useTripMembers = membershipEnabled ? usePhase1TripMembers : useLegacyTripMembers;
