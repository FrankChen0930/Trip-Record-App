/** Public synthetic receipts only; shared by unit tests and the loopback probe. */
export const receipt = {
  batchId: 'synthetic-batch', actorId: 'synthetic-member', target: { type: 'trip', id: 'synthetic-trip' },
  requestId: 'synthetic-request', digest: 'synthetic-digest', at: '2026-12-28T00:00:00Z',
  counts: { NEW: 11, FILL_BLANKS: 0, DUPLICATE: 0, CONFLICT: 0, REQUIRES_CONFIRMATION: 0, REJECTED: 0 },
  createdIds: ['synthetic-1', 'synthetic-2', 'synthetic-3'], updatedIds: [],
  pending: [{ item: { client_ref: 'candidate-4', payload: { name_zh: '首爾 서울 🧳', description: '$literal' } }, classification: 'NEW', reasons: [], before: {}, after: { name_zh: '首爾 서울 🧳', description: '$literal' }, warnings: [] }],
  warnings: [], committed: { 'candidate-1': 'synthetic-1', 'candidate-2': 'synthetic-2', 'candidate-3': 'synthetic-3' },
  appliedHashes: ['synthetic-hash'], sources: [],
};
export const flightJSON = value => JSON.stringify(value, (_key, v) => typeof v === 'string' && v.startsWith('$') ? '$' + v : v);
export const inline = value => '0:{"a":"$@1","f":"","b":"synthetic-build"}\n1:' + flightJSON({ ok: true, data: value }) + '\n';

export const referenced = value => '0:{"a":"$@b"}\nb:' + JSON.stringify({ ok: true, data: { ...value, pending: '$a:pending', warnings: '$a:warnings' } }) + '\na:' + flightJSON(value) + '\n';
export const history = value => '0:{"a":"$@1"}\n1:' + flightJSON({ ok: true, data: [value] }) + '\n';
