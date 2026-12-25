import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { useQueryClient } from '@tanstack/react-query';
import { useSessionMutation as useMutation } from '@/features/auth/useSessionMutation';
import { journalApi } from '../api';
import { enqueueJournalSave } from '../saveQueue';
import { getJournalDraft, clearJournalDraft } from '../drafts';

// 儲存（upsert）某天的日記。成功後讓 ['journals', tripId] 快取失效並重抓，
// 取代原本手動再 select 一次的寫法。
export function useSaveJournal(tripId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (vars: { day: number; content: string }) => {
      const operation = captureSessionOperation();
      if (!tripId) throw new Error('缺少旅程');
      const draft = getJournalDraft(tripId, vars.day, operation);
      await enqueueJournalSave(tripId, vars.day, vars.content, async content => {
        const { error } = await operation.run(() => journalApi.upsert({
          trip_id: tripId, day: vars.day, content,
        }));
        if (error) throw error;
      });
      operation.assert();
      // Hook-level cleanup also runs after the editor unmounts. A coalesced older
      // caller may only clear the exact draft it submitted.
      if (draft?.content === vars.content) clearJournalDraft(tripId, vars.day, draft, operation);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['journals', tripId] });
    },
  });
}
