// 每筆備忘錄各自合併修改；同一筆的網路寫入必須依序完成。
export function createAutosaveQueue<T extends object>(
  write: (id: string, updates: T) => Promise<void>,
  delay = 600,
) {
  type Waiter = { resolve: () => void; reject: (error: Error) => void };
  type Entry = {
    pending?: T;
    waiters: Waiter[];
    timer?: ReturnType<typeof setTimeout>;
    running?: Promise<void>;
    ready: boolean;
  };
  let disposed = false;
  const entries = new Map<string, Entry>();

  function start(id: string, entry: Entry): Promise<void> | undefined {
    if (entry.running || !entry.pending || !entry.ready) return entry.running;
    const updates = entry.pending;
    const waiters = entry.waiters;
    entry.pending = undefined;
    entry.waiters = [];
    entry.ready = false;
    // 延到微任務開始，確保同步完成或拋錯的 writer 也有 running 狀態。
    entry.running = Promise.resolve().then(() => { if (!disposed) return write(id, updates); }).then(
      () => { waiters.forEach(({ resolve }) => resolve()); },
      (cause: unknown) => {
        const error = cause instanceof Error ? cause : new Error('備忘錄儲存失敗', { cause });
        waiters.forEach(({ reject }) => reject(error));
      },
    ).finally(() => {
      entry.running = undefined;
      if (entry.pending && entry.ready) void start(id, entry);
      else if (!entry.pending) entries.delete(id);
    });
    return entry.running;
  }

  async function flush(id?: string): Promise<void> {
    const selected = id ? [id] : [...entries.keys()];
    await Promise.all(selected.map(async (key) => {
      const entry = entries.get(key);
      if (!entry) return;
      while (entry.pending || entry.running) {
        clearTimeout(entry.timer);
        entry.ready = true;
        await start(key, entry);
      }
    }));
  }

  return {
    hasUnsaved: () => entries.size > 0,
    dispose() {
      disposed = true;
      for (const entry of entries.values()) {
        clearTimeout(entry.timer);
        entry.pending = undefined;
        entry.waiters.forEach(({ resolve }) => resolve());
        entry.waiters = [];
      }
      entries.clear();
    },
    enqueue(id: string, updates: T, immediate = false): Promise<void> {
      if (disposed) return Promise.resolve();
      const entry = entries.get(id) ?? { waiters: [], ready: false };
      entries.set(id, entry);
      entry.pending = { ...entry.pending, ...updates };
      clearTimeout(entry.timer);
      const result = new Promise<void>((resolve, reject) => { entry.waiters.push({ resolve, reject }); });
      entry.ready = immediate;
      if (immediate) void start(id, entry);
      else entry.timer = setTimeout(() => {
        entry.ready = true;
        void start(id, entry);
      }, delay);
      return result;
    },
    flush,
  };
}
