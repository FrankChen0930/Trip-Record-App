import test from 'node:test';
import assert from 'node:assert/strict';
import { actionReceipt, flightResponseText } from './browser-perf-auth.mjs';

const receipt = {
  batchId: 'synthetic-batch', actorId: 'synthetic-member', target: { type: 'trip', id: 'synthetic-trip' },
  requestId: 'synthetic-request', digest: 'synthetic-digest', at: '2026-12-28T00:00:00Z',
  counts: { NEW: 11, FILL_BLANKS: 0, DUPLICATE: 0, CONFLICT: 0, REQUIRES_CONFIRMATION: 0, REJECTED: 0 },
  createdIds: ['synthetic-1', 'synthetic-2', 'synthetic-3'], updatedIds: [],
  pending: [{ item: { client_ref: 'candidate-4', payload: { name_zh: '合成候選', description: '$literal' } }, classification: 'NEW', reasons: [], before: {}, after: { name_zh: '合成候選', description: '$literal' }, warnings: [] }],
  warnings: [], committed: { 'candidate-1': 'synthetic-1', 'candidate-2': 'synthetic-2', 'candidate-3': 'synthetic-3' },
  appliedHashes: ['synthetic-hash'], sources: [],
};
const flightJSON = value => JSON.stringify(value, (_key, v) => typeof v === 'string' && v.startsWith('$') ? '$' + v : v);
const inline = value => '0:{"a":"$@1","f":"","b":"synthetic-build"}\n1:' + flightJSON({ ok: true, data: value }) + '\n';

test('browser apply and API replay decode UTF-8 bytes identically despite different text decoders', async () => {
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
