import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withMemoKeepalive } from './keepaliveFetch.ts';

const url = 'http://127.0.0.1/rest/v1/trip_memos?id=eq.1';
test('only small memo PATCH requests outlive the page', () => {
  assert.equal(withMemoKeepalive(url, { method: 'PATCH', body: '{}' }).keepalive, true);
  assert.equal(withMemoKeepalive(new URL(url), { method: 'PATCH', body: '{}' }).keepalive, true);
  assert.equal(withMemoKeepalive(url, { method: 'GET' }).keepalive, undefined);
  assert.equal(withMemoKeepalive('http://127.0.0.1/rest/v1/trips', { method: 'PATCH', body: '{}' }).keepalive, undefined);
  // Multi-byte text is measured in bytes; an oversized keepalive request would be refused.
  assert.equal(withMemoKeepalive(url, { method: 'PATCH', body: '字'.repeat(21_000) }).keepalive, undefined);
});
test('keeps the abort signal so an account switch still cancels the write', () => {
  const { signal } = new AbortController();
  assert.equal(withMemoKeepalive(url, { method: 'PATCH', body: '{}', signal }).signal, signal);
});
