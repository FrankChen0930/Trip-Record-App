import { useMembers } from './useMembers';
import { useVisibleMembers } from './useVisibleMembers';
import { useGroupMembers } from '@/features/groups/hooks/useGroups';
import { useTrip } from '@/features/trips/hooks/useTrip';
import type { Member } from '@/lib/types';

// 旅程範圍的成員名單（p9）：旅程掛在某身分組 → 只回該組成員（記帳的代墊/分攤、票券名單都用這份，
// 不再把全站成員都列出來）；旅程沒掛組（公開）→ 回操作者可見的成員。
// 不手動 memo（React Compiler 會處理；手動寫反而觸發 preserve-manual-memoization）。
export function useTripMembers(tripId: string | undefined) {
  const trip = useTrip(tripId);
  const members = useMembers();
  const groups = useGroupMembers();
  const { visible } = useVisibleMembers();
  const error = trip.error ?? members.error ?? groups.error;
  const isLoading = trip.isLoading || members.isLoading || groups.isLoading;
  const refetch = () => Promise.all([trip.refetch(), members.refetch(), groups.refetch()]);
  let data: Member[] = [];
  if (!error && !isLoading) {
    if (trip.data?.group_id) {
      const groupId = trip.data.group_id;
      const ids = new Set((groups.data ?? []).filter(gm => gm.group_id === groupId).map(gm => gm.member_id));
      data = (members.data ?? []).filter(m => ids.has(m.id));
    } else data = visible;
  }
  return { data, error, isLoading, refetch };
}
