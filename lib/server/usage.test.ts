import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStorageUsage, loadStorageUsage, type UsagePhoto } from './usage.ts';
const row: UsagePhoto = { id: 'demo-photo', tripId: 'demo-trip', groupId: 'demo-group', isStorage: true, storagePath: 'demo/object', sizeBytes: 70, thumbnailPath: null, recycled: false };
test('usage deduplicates shared objects in group/total and excludes external URLs; unknown uploaders grouped', () => {
  const usage = computeStorageUsage([row, { ...row, id: 'demo-copy', tripId: 'demo-trip-2' }, { ...row, id: 'demo-external', isStorage: false, sizeBytes: 999 }], { referenceBytes: 100, thresholds: [70, 85, 95] });
  assert.equal(usage.total.photoCount, 3); assert.equal(usage.total.objectCount, 1); assert.equal(usage.total.totalBytes, 70);
  assert.equal(usage.groups[0].totalBytes, 70); assert.equal(usage.uploaders[0].id, 'unknown'); assert.equal(usage.actualStoredBytes, null);
});
test('usage unknown metadata remains unknown, invalid/conflicting sizes do not become zero', () => {
  for (const sizeBytes of [undefined, null, -1, 1.5, NaN]) assert.equal(computeStorageUsage([{ ...row, sizeBytes }]).total.totalBytes, null);
  assert.equal(computeStorageUsage([row, { ...row, sizeBytes: 80 }]).total.totalBytes, null);
});
test('usage classifies thresholds without enforcement, categories and reference validation', () => {
  for (const [sizeBytes, warning] of [[69, 'normal'], [70, 'notice'], [85, 'warning'], [95, 'critical'], [200, 'critical']] as const) {
    assert.equal(computeStorageUsage([{ ...row, sizeBytes }], { referenceBytes: 100, thresholds: [70, 85, 95] }).total.warning, warning);
  }
  assert.equal(computeStorageUsage([row]).total.warning, 'unknown');
  assert.equal(computeStorageUsage([{ ...row, thumbnailPath: undefined }]).total.totalBytes, null);
  assert.equal(computeStorageUsage([{ ...row, recycled: undefined }]).total.recycledBytes, null);
  const u = computeStorageUsage([{ ...row, recycled: true, thumbnailPath: 'demo/thumb', thumbnailBytes: 5 }]);
  assert.equal(u.total.recycledBytes, 75); assert.equal(u.total.totalBytes, 75);
  for (const thresholds of [[85, 70, 95], [0, 85, 95], [70, 85, 101], [70, 85]]) assert.throws(() => computeStorageUsage([], { referenceBytes: 100, thresholds: thresholds as [number, number, number] }));
  assert.throws(() => computeStorageUsage([], { referenceBytes: -1, thresholds: [70, 85, 95] }));
});
test('usage loader calls only caller-scoped RPC and redacts failures', async () => {
  const client = { rpc: async (name: string) => { assert.equal(name, 'app_storage_usage_rows'); return { data: [row], error: null }; } };
  assert.equal((await loadStorageUsage(client as never)).total.photoCount, 1);
  await assert.rejects(loadStorageUsage({ rpc: async () => ({ data: null, error: { message: 'private' } }) } as never), { message: 'USAGE_UNAVAILABLE' });
});
test('A09 reference and edited thresholds recompute loaded rows including thumbnail and uploader totals', () => {
 const rows=[{...row,sizeBytes:80,thumbnailPath:'demo/thumb',thumbnailBytes:5,uploaderMemberId:'synthetic-member'}];
 assert.equal(computeStorageUsage(rows,{referenceBytes:100,thresholds:[70,85,95]}).total.warning,'warning');
 const changed=computeStorageUsage(rows,{referenceBytes:200,thresholds:[40,60,90]});
 assert.equal(changed.total.warning,'notice');assert.equal(changed.total.totalBytes,85);
 assert.equal(changed.uploaders[0].id,'synthetic-member');
 assert.equal(computeStorageUsage([{...rows[0],thumbnailBytes:null}]).total.totalBytes,null);
});
