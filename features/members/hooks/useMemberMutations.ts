import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { requireMutationRows } from '@/lib/mutationResult';
import { useQueryClient } from '@tanstack/react-query';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { membersApi } from '../api';
import { groupsApi } from '@/features/groups/api';

// 新增成員（可同時掛進身分組）。成功後讓 ['members'] 與 ['group_members'] 快取失效重抓。
export function useAddMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { real_name: string; nickname: string; groupIds?: string[] }) => {
      const operation = captureSessionOperation();
      const { groupIds, ...member } = payload;
      const { data, error } = await operation.run(() => membersApi.create(member));
      requireMutationRows({ data, error });
      if (!data) throw new Error('建立成員失敗，請確認權限。');
      for (const groupId of groupIds ?? []) {
        requireMutationRows(await operation.run(() => groupsApi.addMember(groupId, data.id)));
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['members'] });
      queryClient.invalidateQueries({ queryKey: ['group_members'] });
    },
  });
}

// 刪除成員。
export function useDeleteMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const operation = captureSessionOperation();
      const result = await operation.run(() => membersApi.remove(id));
      requireMutationRows(result);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['members'] }),
  });
}
