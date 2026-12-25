import { loadLegacyTriage } from '@/lib/server/legacy';
export type { LegacyTriage } from '@/lib/server/legacy';
import { loadStorageUsage } from '@/lib/server/usage';
import { supabase } from '@/lib/supabase/client';
import { MembershipApiError } from '@/features/invitations/errors';
export interface RosterMember { id: string; nickname: string | null; user_id: string | null }
export interface ManagementGroup { id: string; name: string }
export interface GroupRelation { group_id: string; member_id: string; role: 'admin' | 'member' }
export interface ManagedTrip { version: number; id: string; name: string; group_id: string | null; organizer_member_id: string | null; visibility: 'private' | 'limited' | 'group_shared' }
async function checked<T>(request: PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>): Promise<T> {
  const { data, error } = await request;
  if (error) throw new MembershipApiError(error);
  return data as T;
}
/** Explicit projections only; never request PIN, email, or unavailable status columns. RLS remains authoritative. */
export const managementApi = {
  addExisting: (groupId: string, memberId: string) => checked<boolean>(supabase.rpc('app_add_existing_group_member', { p_group: groupId, p_member: memberId, p_role: 'member' })),
  legacy: () => loadLegacyTriage(supabase),
  assignLegacy: (kind: 'trip' | 'favorite', target: string, to: string, reason: string) => checked<string>(supabase.rpc('app_assign_legacy', { p_kind: kind, p_target: target, p_to: to, p_reason: reason })),
  undoLegacy: (assignment: string, reason: string) => checked<null>(supabase.rpc('app_undo_legacy_assignment', { p_assignment: assignment, p_reason: reason })),
  usage: () => loadStorageUsage(supabase),
  members: () => checked<RosterMember[]>(supabase.rpc('app_list_members').then(result => ({ ...result, data: result.data?.map((m: RosterMember) => ({ id: m.id, nickname: m.nickname, user_id: m.user_id })) }))),
  groups: () => checked<ManagementGroup[]>(supabase.from('groups').select('id,name').order('created_at')),
  relations: () => checked<GroupRelation[]>(supabase.from('group_members').select('group_id,member_id,role')),
  trips: () => checked<ManagedTrip[]>(supabase.from('trips').select('id,name,group_id,organizer_member_id,visibility,version')),
};
