import { supabase } from '@/lib/supabase/client';
import { MembershipApiError } from '@/features/invitations/errors';
export interface RosterMember { id: string; nickname: string | null; user_id: string | null }
export interface ManagementGroup { id: string; name: string }
export interface GroupRelation { group_id: string; member_id: string; role: 'admin' | 'member' }
export interface ManagedTrip { id: string; name: string; group_id: string | null; organizer_member_id: string | null; visibility: 'private' | 'limited' | 'group_shared' }
async function checked<T>(request: PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>): Promise<T> {
  const { data, error } = await request;
  if (error) throw new MembershipApiError(error);
  return data as T;
}
/** Explicit projections only; never request PIN, email, or unavailable status columns. RLS remains authoritative. */
export const managementApi = {
  members: () => checked<RosterMember[]>(supabase.rpc('app_list_members').then(result => ({ ...result, data: result.data?.map((m: RosterMember) => ({ id: m.id, nickname: m.nickname, user_id: m.user_id })) }))),
  groups: () => checked<ManagementGroup[]>(supabase.from('groups').select('id,name').order('created_at')),
  relations: () => checked<GroupRelation[]>(supabase.from('group_members').select('group_id,member_id,role')),
  trips: () => checked<ManagedTrip[]>(supabase.from('trips').select('id,name,group_id,organizer_member_id,visibility')),
};
