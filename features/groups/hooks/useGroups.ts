import { queryError } from '@/lib/queryError';
import { useQuery } from '@tanstack/react-query';
import { groupsApi } from '../api';
import type { Group, GroupMember } from '@/lib/types';

export function useGroups() {
  return useQuery({
    queryKey: ['groups'],
    queryFn: async (): Promise<Group[]> => {
      const { data, error, status } = await groupsApi.list();
      if (error) throw queryError(error, status);
      return data ?? [];
    },
  });
}

export function useGroupMembers() {
  return useQuery({
    queryKey: ['group_members'],
    queryFn: async (): Promise<GroupMember[]> => {
      const { data, error, status } = await groupsApi.listMembers();
      if (error) throw queryError(error, status);
      return data ?? [];
    },
  });
}
