// No tokens or user data live here. Async work captures a generation and fails
// closed after an identity change, even if its transport cannot be aborted.
let generation = 0;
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
  if (generation !== expected) throw new Error('SESSION_CHANGED');
}

export function createIdentityBoundary(reset: () => void) {
  let previous: string | null | undefined;
  return (event: string, user: string | null) => {
    if (previous !== user || event === 'SIGNED_OUT') reset();
    previous = user;
  };
}
