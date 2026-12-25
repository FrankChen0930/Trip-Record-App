// Only identity and generation live here, never tokens or content. Async work fails
// closed after an identity change, even if its transport cannot be aborted.
let generation = 0;
let userId: string | null = null;
let controller = new AbortController();
export const sessionSignal = () => controller.signal;
const cleanups = new Set<() => void>();
export const sessionGeneration = () => generation;
export function onSessionReset(cleanup: () => void) { cleanups.add(cleanup); }
export function resetSessionState(storage?: Pick<Storage, 'length' | 'key' | 'removeItem'>) {
  generation++;
  controller.abort();
  controller = new AbortController();
  cleanups.forEach(cleanup => cleanup());
  try {
    const keys = Array.from({ length: storage?.length ?? 0 }, (_, i) => storage!.key(i));
    for (const key of keys) if (key && (key === 'my_member_id' || key === 'plan-panel-sizes:v1' || /^trip_.*_(dayZero|photoDay)$/.test(key))) storage!.removeItem(key);
  } catch { /* Storage may be unavailable; in-memory cleanup still runs. */ }
}
export function assertSessionGeneration(expected: number) {
  if (generation !== expected) throw new SessionChangedError();
}

export function createIdentityBoundary(reset: () => void) {
  let previous: string | null | undefined;
  return (event: string, user: string | null) => {
    userId = user;
    if (previous !== user || event === 'SIGNED_OUT') reset();
    previous = user;
  };
}

export class SessionChangedError extends Error {
  readonly code = 'SESSION_CHANGED';
  constructor() { super('SESSION_CHANGED'); this.name = 'SessionChangedError'; }
}
export const isSessionChangedError = (error: unknown): error is SessionChangedError =>
  error instanceof SessionChangedError;

// Capture at the user action, before optimistic work, compression or queue waits.
export function captureSessionOperation() {
  const identity = { userId, generation };
  const signal = controller.signal;
  const assert = () => {
    if (identity.generation !== generation || identity.userId !== userId || signal.aborted)
      throw new SessionChangedError();
  };
  return {
    ...identity, signal, assert,
    async run<T>(task: () => T | PromiseLike<T>): Promise<T> {
      assert();
      try {
        const request = task();
        // PostgREST builders support cancellation; non-cancellable work still fails closed.
        const abortable = request as { abortSignal?: (signal: AbortSignal) => unknown } | null;
        abortable?.abortSignal?.(signal);
        const result = await request;
        assert();
        return result;
      } catch (error) {
        assert();
        throw error;
      }
    },
  };
}
export type SessionOperation = ReturnType<typeof captureSessionOperation>;

// A confirmation opened by A must not authorize a new mutation under B.
export async function confirmInSession(confirm: () => Promise<boolean>): Promise<boolean> {
  try { return await captureSessionOperation().run(confirm); }
  catch (error) {
    if (isSessionChangedError(error)) return false;
    throw error;
  }
}

// Deferred actions capture the original identity before entering the timer queue.
export function scheduleSessionTask(task: () => void, delay: number) {
  const operation = captureSessionOperation();
  const cancel = () => { clearTimeout(timer); operation.signal.removeEventListener('abort', cancel); };
  const timer = setTimeout(() => {
    cancel();
    try { operation.assert(); } catch { return; }
    task();
  }, delay);
  operation.signal.addEventListener('abort', cancel, { once: true });
  return cancel;
}
