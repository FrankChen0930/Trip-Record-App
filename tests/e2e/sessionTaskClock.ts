import { expect, type Page } from '@playwright/test';

// Only scheduleSessionTask uses this clock in the disposable E2E snapshot.
// Next navigation, React Query, RAF, auth and the browser clock keep running.
declare global {
  interface Window {
    __e2eSessionTaskClock: {
      setTimeout: (callback: () => void, delay: number) => number;
      clearTimeout: (id: number) => void;
      advance: (ms: number) => void;
      pending: () => number;
    };
  }
}

export async function installSessionTaskClock(page: Page) {
  await page.addInitScript(() => {
    let now = 0;
    let next = 0;
    const tasks = new Map<number, { callback: () => void; at: number }>();
    window.__e2eSessionTaskClock = {
      setTimeout(callback, delay) {
        const id = ++next;
        tasks.set(id, { callback, at: now + delay });
        return id;
      },
      clearTimeout(id) { tasks.delete(id); },
      advance(ms) {
        now += ms;
        for (const [id, task] of tasks) {
          if (task.at <= now) {
            tasks.delete(id);
            task.callback();
          }
        }
      },
      pending: () => tasks.size,
    };
  });
}

export async function expectPendingSessionTasks(page: Page, count: number) {
  await expect.poll(() => page.evaluate(() => window.__e2eSessionTaskClock.pending())).toBe(count);
}

export async function advanceSessionTasks(page: Page, ms = 1800) {
  await page.evaluate(ms => window.__e2eSessionTaskClock.advance(ms), ms);
}
