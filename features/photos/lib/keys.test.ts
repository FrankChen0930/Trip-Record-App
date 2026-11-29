import { test } from 'node:test';
import assert from 'node:assert/strict';
import { thumbKeyFor, objectReferenceKeys, isPhotoObjectKey } from './keys.ts';

test('縮圖固定使用 WebP，支援舊照片副檔名', () => {
  assert.equal(thumbKeyFor('trips/a/day1/x.webp'), 'trips/a/day1/x_thumb.webp');
  assert.equal(thumbKeyFor('trips/a/day0/x.JPG'), 'trips/a/day0/x_thumb.webp');
});
test('刪除縮圖時檢查所有可能的原圖與縮圖本身', () => {
  const keys = objectReferenceKeys('trips/a/day1/x_thumb.webp');
  assert.ok(keys.includes('trips/a/day1/x.jpg'));
  assert.ok(keys.includes('trips/a/day1/x.JpG'));
  assert.ok(objectReferenceKeys('trips/a/day1/x_THUMB.WEBP').includes('trips/a/day1/x.webp'));
  assert.ok(keys.includes('trips/a/day1/x.webp'));
  assert.ok(keys.includes('trips/a/day1/x_thumb.webp'));
  assert.deepEqual(objectReferenceKeys('trips/a/day1/x.mov'), ['trips/a/day1/x.mov']);
});
test('物件 key 嚴格限制路徑、檔名與副檔名', () => {
  for (const key of ['trips/a/day0/abc-123.webp', 'trips/a/day99/abc_thumb.webp']) assert.ok(isPhotoObjectKey(key));
  for (const key of ['trips/a/../x.webp', 'trips/a/day1/x.svg', 'trips/a/day100/x.webp', 'trips/a/day1/x/y.webp', 'trips/a/day1/x.webp?x', 'other/a/day1/x.webp']) assert.equal(isPhotoObjectKey(key), false);
});
