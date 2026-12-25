import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAutosaveQueue } from './autosave.ts';

test('合併同一筆修改，並分別計時不同備忘錄', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const writes: Array<[string, object]> = [];
  const queue = createAutosaveQueue<{ title?: string; content?: string }>(async (id, updates) => {
    writes.push([id, updates]);
  });
  const first = queue.enqueue('a', { title: '標題' });
  t.mock.timers.tick(300);
  const second = queue.enqueue('a', { content: '最新內容' });
  const third = queue.enqueue('b', { content: '另一筆' });
  t.mock.timers.tick(599);
  assert.equal(writes.length, 0);
  t.mock.timers.tick(1);
  await Promise.all([first, second, third]);
  assert.deepEqual(writes, [['a', { title: '標題', content: '最新內容' }], ['b', { content: '另一筆' }]]);
});

test('同一筆寫入序列化，flush 會送出最新待存內容', async () => {
  const writes: string[] = [];
  let finish!: () => void;
  const queue = createAutosaveQueue<{ content: string }>(async (_id, updates) => {
    writes.push(updates.content);
    if (writes.length === 1) await new Promise<void>((resolve) => { finish = resolve; });
  });
  const first = queue.enqueue('a', { content: '舊內容' }, true);
  const second = queue.enqueue('a', { content: '新內容' });
  const flushed = queue.flush();
  await Promise.resolve();
  assert.deepEqual(writes, ['舊內容']);
  finish();
  await Promise.all([first, second, flushed]);
  assert.deepEqual(writes, ['舊內容', '新內容']);
});

test('失敗會通知呼叫端，且不會阻擋下一次寫入', async () => {
  let attempts = 0;
  const queue = createAutosaveQueue<{ content: string }>(async () => {
    if (++attempts === 1) throw new Error('儲存失敗');
  });
  await assert.rejects(queue.enqueue('a', { content: '第一次' }, true), /儲存失敗/);
  await queue.enqueue('a', { content: '重試' }, true);
  assert.equal(attempts, 2);
});

test('卸載時 flush 不等待 debounce，且重複 flush 不會重複寫入', async () => {
  const writes: object[] = [];
  const queue = createAutosaveQueue<{ content: string }>(async (_id, updates) => { writes.push(updates); });
  const saved = queue.enqueue('a', { content: '離開前的輸入' });
  await Promise.all([queue.flush(), queue.flush(), saved]);
  assert.deepEqual(writes, [{ content: '離開前的輸入' }]);
});

test('核取操作立即合併同一筆待存內容，不影響其他筆計時', async () => {
  const writes: Array<[string, object]> = [];
  const queue = createAutosaveQueue<{ content?: string; is_checked?: boolean }>(async (id, updates) => {
    writes.push([id, updates]);
  });
  const first = queue.enqueue('a', { content: '待辦內容' });
  const other = queue.enqueue('b', { content: '另一筆' });
  await queue.enqueue('a', { is_checked: true }, true);
  await first;
  assert.deepEqual(writes, [['a', { content: '待辦內容', is_checked: true }]]);
  await queue.flush();
  await other;
});

test('重抓前 flush 所有備忘錄，刪除別筆後仍能讀回最新草稿', async () => {
  const db = new Map([['a', '舊內容'], ['b', '待刪除']]);
  const queue = createAutosaveQueue<{ content: string }>(async (id, updates) => {
    db.set(id, updates.content);
  });
  const pending = queue.enqueue('a', { content: '最新草稿' });
  db.delete('b');
  await queue.flush();
  await pending;
  assert.deepEqual([...db], [['a', '最新草稿']]);
});

test('disposing account queue drops pending writes, including already scheduled microtasks', async () => {
  const writes: unknown[] = [];
  const queue = createAutosaveQueue(async (id, updates: { content: string }) => { writes.push([id, updates]); });
  const pending = queue.enqueue('a', { content: 'user A draft' });
  const immediate = queue.enqueue('b', { content: 'user A immediate' }, true);
  queue.dispose();
  await Promise.all([pending, immediate, queue.flush(), queue.enqueue('c', { content: 'stale component' }, true)]);
  assert.deepEqual(writes, []);
});

test('hasUnsaved 涵蓋等待中與傳送中的內容，完成後才解除', async () => {
  let finish!: () => void;
  const queue = createAutosaveQueue<{ content: string }>(() => new Promise<void>((resolve) => { finish = resolve; }));
  assert.equal(queue.hasUnsaved(), false);
  const waiting = queue.enqueue('a', { content: '內容' });
  assert.equal(queue.hasUnsaved(), true);
  const flushed = queue.flush();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(queue.hasUnsaved(), true);
  finish();
  await Promise.all([waiting, flushed]);
  assert.equal(queue.hasUnsaved(), false);
});
