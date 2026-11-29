import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitForRouteCommit } from './routeCommit.ts';
import { acquireTransition } from './transitionLock.ts';

function frames() {
  const callbacks = new Map<number, () => void>();
  let next = 0;
  return {
    schedule: (callback: () => void) => { callbacks.set(++next, callback); return next; },
    cancel: (id: number) => { callbacks.delete(id); },
    draw: () => { for (const callback of [...callbacks.values()]) callback(); },
    count: () => callbacks.size,
  };
}

test('提交前不解鎖；提交後仍等下一影格，重複通知只排一次', async () => {
  const raf = frames();
  const wait = waitForRouteCommit(raf.schedule, raf.cancel);
  let settled = false;
  void wait.promise.then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false);
  wait.commit();
  wait.commit();
  assert.equal(raf.count(), 1);
  await Promise.resolve();
  assert.equal(settled, false);
  raf.draw();
  await wait.promise;
  assert.equal(settled, true);
  assert.equal(raf.count(), 0);
});

test('1200ms 上限釋放未提交的路由，之後通知不再排影格', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const raf = frames();
  const wait = waitForRouteCommit(raf.schedule, raf.cancel);
  let settled = false;
  void wait.promise.then(() => { settled = true; });
  context.mock.timers.tick(1199);
  await Promise.resolve();
  assert.equal(settled, false);
  context.mock.timers.tick(1);
  await wait.promise;
  wait.commit();
  assert.equal(raf.count(), 0);
});

test('取消可重複呼叫，並清除等待中的影格', async () => {
  const raf = frames();
  const wait = waitForRouteCommit(raf.schedule, raf.cancel);
  wait.commit();
  wait.cancel();
  wait.cancel();
  await wait.promise;
  assert.equal(raf.count(), 0);
});

test('共用鎖阻止轉場重疊，舊清理不能解開新的鎖', () => {
  const first = acquireTransition();
  assert.ok(first);
  assert.equal(acquireTransition(), undefined);
  first();
  const second = acquireTransition();
  assert.ok(second);
  first();
  assert.equal(acquireTransition(), undefined);
  second();
  const third = acquireTransition();
  assert.ok(third);
  third();
});
