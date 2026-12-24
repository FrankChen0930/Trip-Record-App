import { supabase } from '@/lib/supabase/client';

export interface GroupData { name: string; color: string; icon: string; }

export const groupsApi = {
  list: () => supabase.from('groups').select('*').order('created_at'),
  create: (data: GroupData) => supabase.from('groups').insert([data]).select('id'),
  update: (id: string, data: GroupData) => supabase.from('groups').update(data).eq('id', id).select('id'),
  remove: (id: string) => supabase.from('groups').delete().eq('id', id).select('id'),

  listMembers: () => supabase.from('group_members').select('*'),
  addMember: (groupId: string, memberId: string) =>
    supabase.from('group_members').insert([{ group_id: groupId, member_id: memberId }]).select('id'),
  removeMember: (id: string) => supabase.from('group_members').delete().eq('id', id).select('id'),
};
