import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { requireMutationRows } from '@/lib/mutationResult';
import { useQueryClient } from '@tanstack/react-query';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { groupsApi, type GroupData } from '../api';

export function useSaveGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { id: string | null; data: GroupData }) => {
      const operation = captureSessionOperation();
      const result = vars.id
        ? await operation.run(() => groupsApi.update(vars.id!, vars.data))
        : await operation.run(() => groupsApi.create(vars.data));
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['groups'] }),
  });
}

export function useDeleteGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const operation = captureSessionOperation();
      const result = await operation.run(() => groupsApi.remove(id));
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
      const operation = captureSessionOperation();
      const result = vars.existingId
        ? await operation.run(() => groupsApi.removeMember(vars.existingId!))
        : await operation.run(() => groupsApi.addMember(vars.groupId, vars.memberId));
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['group_members'] }),
  });
}
