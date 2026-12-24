/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Synthetic unit/contract fixtures only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createManualPlace, snapshotPlace } from './place.ts';
import { money } from './money.ts';
import type { PlaceContext } from './place.ts';
test('B01 manual place needs name or HTTPS link only and no fabricated geography', () => {
  assert.deepEqual(createManualPlace({ id: 'demo', nameZh: '範例咖啡' }), { id: 'demo', nameZh: '範例咖啡' });
  assert.equal(createManualPlace({ id: 'demo', manualLink: 'https://example.org/demo' }).category, undefined);
  assert.throws(() => createManualPlace({ id: 'demo' }));
  assert.throws(() => createManualPlace({ id: 'demo', manualLink: 'http://example.org' }));
});
test('B01 shared objective fields exclude scoped context and completed snapshots survive changes', () => {
  const place = { ...createManualPlace({ id: 'p', nameZh: '範例咖啡' }), address: '範例路1號', cost: { currency: 'KRW', unit: 'person', min: money(6000, 'KRW') } } as const;
  const contexts: PlaceContext[] = ['A', 'B'].map(id => ({ id, placeId: 'p', scope: { type: 'group', id }, note: `範例${id}`, listIds: [id], tags: [] }));
  const snapshot = snapshotPlace(place, '2027-01-20');
  place.cost.min.amountMinor = '7000';
  contexts[0].note = '範例私有更新';
  assert.equal(snapshot.cost?.min?.amountMinor, '6000');
  assert.equal('note' in place, false); assert.equal(contexts[1].note, '範例B');
});
