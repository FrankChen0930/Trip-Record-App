import { captureSessionOperation, onSessionReset, SessionChangedError, type SessionOperation } from '../auth/sessionBoundary';

type Waiter = { resolve: () => void; reject: (error: unknown) => void };
type Job = { content: string; write: (content: string) => Promise<void>; waiters: Waiter[] };
type Queue = { operation: SessionOperation; pending?: Job };
const queues = new Map<string, Queue>();
onSessionReset(() => {
  for (const queue of queues.values()) {
    queue.pending?.waiters.forEach(waiter => waiter.reject(new SessionChangedError()));
    queue.pending = undefined;
  }
  queues.clear();
});

async function drain(key: string, queue: Queue, first: Job) {
  let job: Job | undefined = first;
  while (job) {
    try {
      await queue.operation.run(() => job!.write(job!.content));
      job.waiters.forEach(waiter => waiter.resolve());
    } catch (error) {
      job.waiters.forEach(waiter => waiter.reject(error));
    }
    job = queue.pending;
    queue.pending = undefined;
  }
  if (queues.get(key) === queue) queues.delete(key);
}

// Shared across hook instances/remounts. One in-flight write per session/trip/day;
// pending edits coalesce to the latest content and all their callers settle with it.
export function enqueueJournalSave(tripId: string, day: number, content: string, write: Job['write']) {
  const operation = captureSessionOperation();
  operation.assert();
  const key = JSON.stringify([operation.generation, operation.userId, tripId, day]);
  return new Promise<void>((resolve, reject) => {
    const waiter = { resolve, reject };
    const current = queues.get(key);
    if (current) {
      current.pending = { content, write, waiters: [...(current.pending?.waiters ?? []), waiter] };
      return;
    }
    const queue: Queue = { operation };
    queues.set(key, queue);
    void drain(key, queue, { content, write, waiters: [waiter] });
  });
}
