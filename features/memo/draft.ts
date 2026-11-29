import type { QueryClient, QueryKey } from '@tanstack/react-query';
import type { TripMemo } from '@/lib/types';

// 受控輸入必須在 onChange 的同一個呼叫堆疊更新，不能等 mutation 的 onMutate。
export function setMemoDraft(client: QueryClient, key: QueryKey, revisions: Map<string, number>, id: string, updates: Partial<TripMemo>) {
  // cancelQueries 立即取消舊查詢；不等待其 Promise，避免延後草稿寫入。
  void client.cancelQueries({ queryKey: key });
  const previous = client.getQueryData<TripMemo[]>(key);
  const revision = (revisions.get(id) ?? 0) + 1;
  revisions.set(id, revision);
  client.setQueryData<TripMemo[]>(key, (old) =>
    (old ?? []).map((memo) => memo.id === id ? { ...memo, ...updates } : memo));
  return { previous, revision };
}
