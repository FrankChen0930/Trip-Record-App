import type { Group, Trip } from '../../lib/types.ts';
import type { TripSummary } from '../memberships/api.ts';

type Viewer = { isAdmin: boolean; myId: string | null; myGroupIds: string[] };

// 保留既有規則：未驗證不顯示；成員只看同組，無群組限管理員；管理員看全部。
export function filterHomeTrips(trips: Trip[], viewer: Viewer, groupFilter: string | null, phase1 = false) {
  let result = trips;
  if (phase1) {
    result = viewer.myId ? trips : [];
  } else if (!viewer.isAdmin) {
    result = !viewer.myId ? [] : result.filter(trip => trip.group_id !== null && viewer.myGroupIds.includes(trip.group_id));
  }
  return groupFilter ? result.filter(trip => trip.group_id === groupFilter) : result;
}

export function homeAvailableGroups(groups: Group[], viewer: Viewer) {
  if (viewer.isAdmin) return groups;
  if (!viewer.myId) return [];
  return groups.filter(group => viewer.myGroupIds.includes(group.id));
}

// RPC summaries deliberately omit group/roster/private fields. Raw rows are participant-only under Phase 1 RLS.
export function mergeTripSummaries(trips: Trip[], summaries: TripSummary[]): Trip[] {
  const raw = new Map(trips.map(t => [t.id, t]));
  return summaries.map(s => raw.get(s.id) ?? {
    id: s.id, name: s.name ?? '未命名旅程', start_date: s.start_date ?? '',
    end_date: s.end_date, cover_url: s.cover_url, group_id: null, shared_preview: true,
  }).sort((a, b) => b.start_date.localeCompare(a.start_date));
}
