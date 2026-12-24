/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Synthetic unit/contract fixtures only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourceBadges, recordVerification, visibleSources, visibleAttribution } from './sources.ts';
import type { SourceRecord, FieldAttribution } from './sources.ts';
const source: SourceRecord = { id: 'official', platform: 'official', url: 'https://example.org/demo', obtainedOn: '2026-01-01', lastVerifiedOn: '2026-01-01', visibility: 'public' };
test('C01 freshness default thresholds coexist with official and other badges', () => {
  assert.ok(!sourceBadges(source, 'name', '2026-06-29').includes('stale'));
  assert.ok(sourceBadges(source, 'name', '2026-06-30').includes('stale'));
  assert.deepEqual(sourceBadges(source, 'hours', '2026-01-31', ['consistent']), ['consistent', 'official', 'stale']);
  assert.ok(sourceBadges(source, 'general_transport', '2026-01-15').includes('stale'));
  assert.ok(!sourceBadges(source, 'price', '2026-01-30').includes('stale'));
  assert.ok(sourceBadges({ ...source, lastVerifiedOn: undefined }, 'hours', '2026-01-31').includes('unverified'));
});
test('C01 failed verification keeps date; success updates; regressing dates rejected', () => {
  assert.deepEqual(recordVerification(source, 'unconfirmed', '2026-02-01'), source);
  assert.equal(recordVerification(source, 'closed', '2026-02-01').lastVerifiedOn, '2026-02-01');
  assert.throws(() => recordVerification(source, 'normal', '2025-01-01'));
});
test('C01 field-level conflicting sources retained, private scopes excluded from sharing', () => {
  const privateSource: SourceRecord = { ...source, id: 'private', visibility: 'personal', scopeId: '甲' };
  const attribution: FieldAttribution = { field: 'hours', claims: [{ sourceId: 'official', value: '10–18' }, { sourceId: 'private', value: '11–19' }], adopted: { sourceId: 'official', value: '10–18' } };
  assert.equal(attribution.claims.length, 2);
  assert.deepEqual(visibleSources([source, privateSource], [], true), [source]);
  assert.equal(visibleSources([source, privateSource], [{ visibility: 'personal', id: '甲' }]).length, 2);
  assert.equal(visibleSources([source, privateSource], [{ visibility: 'personal', id: '乙' }]).length, 1);
});

test('C01 source scope types cannot collide and hidden attribution values never escape', () => {
  const privateSource: SourceRecord = { ...source, visibility: 'personal', scopeId: 'same-id' };
  assert.deepEqual(visibleSources([privateSource], [{ visibility: 'group', id: 'same-id' }]), []);
  const result = visibleAttribution({ field: 'hours', claims: [{ sourceId: 'public', value: '10–18' }, { sourceId: 'private', value: '範例私人資訊' }], adopted: { sourceId: 'private', value: '範例私人資訊' } }, ['public']);
  assert.equal(result.claims.length, 1); assert.equal(result.adopted, undefined);
  assert.ok(!JSON.stringify(result).includes('範例私人資訊'));
});
