import type { Group, Trip } from '@/lib/types';

type Viewer = { isAdmin: boolean; myId: string | null; myGroupIds: string[] };

// 保留既有規則：未驗證不顯示；成員只看同組，無群組限管理員；管理員看全部。
export function filterHomeTrips(trips: Trip[], viewer: Viewer, groupFilter: string | null) {
  let result = trips;
  if (!viewer.isAdmin) {
    result = !viewer.myId ? [] : result.filter(trip => trip.group_id !== null && viewer.myGroupIds.includes(trip.group_id));
  }
  return groupFilter ? result.filter(trip => trip.group_id === groupFilter) : result;
}

export function homeAvailableGroups(groups: Group[], viewer: Viewer) {
  if (viewer.isAdmin) return groups;
  if (!viewer.myId) return [];
  return groups.filter(group => viewer.myGroupIds.includes(group.id));
}
