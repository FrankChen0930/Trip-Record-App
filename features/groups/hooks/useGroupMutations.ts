import { requireMutationRows } from '@/lib/mutationResult';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { groupsApi, type GroupData } from '../api';

export function useSaveGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { id: string | null; data: GroupData }) => {
      const result = vars.id
        ? await groupsApi.update(vars.id, vars.data)
        : await groupsApi.create(vars.data);
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['groups'] }),
  });
}

export function useDeleteGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const result = await groupsApi.remove(id);
      requireMutationRows(result);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['groups'] });
      queryClient.invalidateQueries({ queryKey: ['group_members'] });
    },
  });
}

export function useToggleGroupMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { existingId: string | null; groupId: string; memberId: string }) => {
      const result = vars.existingId
        ? await groupsApi.removeMember(vars.existingId)
        : await groupsApi.addMember(vars.groupId, vars.memberId);
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['group_members'] }),
  });
}
