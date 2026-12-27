import test from 'node:test';
import assert from 'node:assert/strict';
import { actionReceipt, flightResponseText } from './browser-perf-auth.mjs';

import { receipt, flightJSON, inline, history } from './p4a2-receipt-fixtures.mjs';

test('captured upstream and API replay buffers decode UTF-8; text decoders are not wire bytes', async () => {
  const sample = { ...receipt, warnings: ['首爾 서울 café 🧳 e\u0301'] };
  const wire = inline(sample), bytes = Buffer.from(wire, 'utf8');
  let bodyReads = 0;
  const response = encoding => ({
    body: async () => { bodyReads++; return Buffer.from(bytes); },
    text: async () => bytes.toString(encoding),
  });
  const browserApply = response('latin1'), apiReplay = response('utf8');
  // Reproduce the old mismatch before exercising the shared byte decoder.
  assert.notDeepEqual(actionReceipt(await browserApply.text()), actionReceipt(await apiReplay.text()));
  const initialText = await flightResponseText(browserApply), replayText = await flightResponseText(apiReplay);
  assert.equal(bodyReads, 2);
  assert.equal(initialText, wire);
  assert.equal(replayText, wire);
  assert.deepEqual(actionReceipt(initialText), sample);
  assert.deepEqual(actionReceipt(replayText), actionReceipt(initialText));
});

test('initial apply deduplicated pending objects and replay inline JSON decode to the entire same receipt', () => {
  // Dev Flight can outline values emitted earlier by debug/async chunks. The
  // first apply and history replay need not share object identity or wire shape.
  const wired = { ...receipt, pending: ['$a:pending:0'], target: '$a:target', warnings: '$a:warnings' };
  const first = ':N123\n2:D{"time":1}\n0:{"a":"$@b","f":"","b":"synthetic-build"}\n' +
    'b:' + JSON.stringify({ ok: true, data: wired }) + '\na:' + flightJSON(receipt) + '\n';
  assert.deepEqual(actionReceipt(first), receipt);
  assert.deepEqual(actionReceipt(inline(receipt)), receipt);
  assert.deepEqual(actionReceipt(first), actionReceipt(inline(receipt)));
});

test('root action result wins over unrelated receipt-shaped history or preview chunks', () => {
  const other = { ...receipt, digest: 'wrong-history', pending: [] };
  assert.deepEqual(actionReceipt('f:' + flightJSON({ ok: true, data: other }) + '\n' + inline(receipt)), receipt);
  assert.throws(() => actionReceipt('f:' + flightJSON({ ok: true, data: receipt }) + '\n0:{"a":"$@1"}\n1:{"ok":false,"error":"synthetic denied"}\n'), /ACTION_RECEIPT/);
});

test('missing, cyclic, unsupported and incomplete Flight receipts fail closed', () => {
  for (const text of [
    '0:{"a":"$@1"}\n1:{"ok":true,"data":"$2"}\n',
    '0:{"a":"$@1"}\n1:{"ok":true,"data":"$1:data"}\n',
    inline({ ...receipt, pending: '$unsupported' }).replace('$$unsupported', '$unsupported'),
    inline({ batchId: 'synthetic', createdIds: [] }),
    '1:' + flightJSON({ ok: true, data: receipt }),
    inline({ ...receipt, createdIds: [123] }),
  ]) assert.throws(() => actionReceipt(text), /ACTION_RECEIPT/);
});

test('decoder preserves real receipt differences instead of normalizing pending or createdIds away', () => {
  for (const changed of [{ ...receipt, pending: [] }, { ...receipt, createdIds: ['different'] }, { ...receipt, digest: 'different' }]) {
    assert.notDeepEqual(actionReceipt(inline(changed)), actionReceipt(inline(receipt)));
  }
});

test('reload history selects exactly the original batch and preserves every receipt field', async () => {
  const { historyReceipt } = await import('./browser-perf-auth.mjs');
  assert.deepEqual(historyReceipt(history(receipt), receipt.batchId), receipt);
  assert.throws(() => historyReceipt(history(receipt), 'missing'), /ACTION_RECEIPT/);
  assert.throws(() => historyReceipt('0:{"a":"$@1"}\n1:' + flightJSON({ ok: true, data: [receipt, receipt] }), receipt.batchId), /ACTION_RECEIPT/);
});

test('forwarding captures API bytes without trusting the already decoded browser Response body', async () => {
  const { forwardFlight } = await import('./browser-perf-auth.mjs');
  const bytes = Buffer.from(inline(receipt));
  const forwarded = [];
  let disposed = false;
  const api = { body: async () => bytes, dispose: async () => { disposed = true; } };
  const route = { fetch: async options => {
    assert.deepEqual(options, { maxRedirects: 0, maxRetries: 0 }); return api;
  }, fulfill: async options => forwarded.push(options) };
  assert.deepEqual(await forwardFlight(route), bytes);
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].response, api);
  assert.deepEqual(forwarded[0].body, bytes);
  assert.equal(disposed, true);
});

test('forwarding does not retry failures or leave APIResponse bodies allocated', async () => {
  const { forwardFlight } = await import('./browser-perf-auth.mjs');
  let disposed = false, fulfilled = false;
  const api = { body: async () => { throw new Error('synthetic body failure'); }, dispose: async () => { disposed = true; } };
  await assert.rejects(forwardFlight({ fetch: async () => api, fulfill: async () => { fulfilled = true; } }), /body failure/);
  assert.equal(disposed, true);
  assert.equal(fulfilled, false);
});
