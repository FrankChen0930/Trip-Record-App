import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { setMemoDraft } from './draft.ts';

test('變更處理函式返回前即更新快取與 revision，舊失敗快照不覆蓋新草稿', () => {
  const client = new QueryClient();
  const key = ['memos', 'trip'];
  client.setQueryData(key, [{ id: 'a', content: 'abcd' }]);
  const revisions = new Map<string, number>();
  const first = setMemoDraft(client, key, revisions, 'a', { content: 'abXcd' });
  assert.equal(client.getQueryData<Array<{ content: string }>>(key)?.[0].content, 'abXcd');
  assert.equal(first.revision, 1);
  const second = setMemoDraft(client, key, revisions, 'a', { content: 'abXYcd' });
  assert.equal(client.getQueryData<Array<{ content: string }>>(key)?.[0].content, 'abXYcd');
  assert.notEqual(revisions.get('a'), first.revision);
  assert.equal(revisions.get('a'), second.revision);
  assert.equal(first.previous?.[0].content, 'abcd');
  client.clear();
});

test('取消重抓後的舊查詢不會覆蓋同步草稿', async () => {
  const client = new QueryClient();
  const key = ['memos', 'trip'];
  client.setQueryData(key, [{ id: 'a', content: '舊內容' }]);
  let resolve!: (value: Array<{ id: string; content: string }>) => void;
  const refetch = client.fetchQuery({ queryKey: key, queryFn: () => new Promise<Array<{ id: string; content: string }>>((done) => { resolve = done; }) });
  const cancelled = refetch.catch(() => {});
  setMemoDraft(client, key, new Map(), 'a', { content: '編輯中段的新內容' });
  assert.equal(client.getQueryData<Array<{ content: string }>>(key)?.[0].content, '編輯中段的新內容');
  resolve([{ id: 'a', content: '伺服器舊內容' }]);
  await cancelled;
  assert.equal(client.getQueryData<Array<{ content: string }>>(key)?.[0].content, '編輯中段的新內容');
  client.clear();
});
