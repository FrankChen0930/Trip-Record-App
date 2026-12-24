import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import type { QueryClient } from '@tanstack/react-query';
import { memoApi } from './api';
import { createAutosaveQueue } from './autosave';
import type { TripMemo } from '@/lib/types';

// 佇列跟著 QueryClient 保留，跨頁卸載後重新掛載也不會讓同一筆寫入交錯。
const queues = new WeakMap<QueryClient, Map<string | undefined, ReturnType<typeof makeQueue>>>();
function makeQueue() {
  const controller = new AbortController();
  const operation = captureSessionOperation();
  const queue = createAutosaveQueue<Partial<TripMemo>>(async (id, updates) => {
    const { error } = await operation.run(() => memoApi.update(id, updates, AbortSignal.any([controller.signal, operation.signal])));
    if (error) throw error;
  });
  return {
    ...queue,
    dispose() { controller.abort(); queue.dispose(); },
    revisions: new Map<string, number>(),
    reportedErrors: new WeakSet<Error>(),
  };
}
export function getMemoAutosaveQueue(client: QueryClient, tripId: string | undefined) {
  let trips = queues.get(client);
  if (!trips) { trips = new Map(); queues.set(client, trips); }
  let queue = trips.get(tripId);
  if (!queue) { queue = makeQueue(); trips.set(tripId, queue); }
  return queue;
}

export function clearMemoAutosaveQueues(client: QueryClient) {
  for (const queue of queues.get(client)?.values() ?? []) {
    queue.revisions.clear();
    queue.dispose();
  }
  queues.delete(client);
}
