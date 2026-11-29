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

const migratedKey = 'trips/96b2eb35-a19e-48db-82e6-88a1cfdd5ff4/day4/1_vAn6yJGFWu10wE_jgnr6NZNDW8IZ7Ky.webp';
const migratedThumbKey = 'trips/96b2eb35-a19e-48db-82e6-88a1cfdd5ff4/day4/1_vAn6yJGFWu10wE_jgnr6NZNDW8IZ7Ky_thumb.webp';

test('接受 Google Drive ID 含底線的原圖與縮圖 key', () => {
  assert.ok(isPhotoObjectKey(migratedKey));
  assert.ok(isPhotoObjectKey(migratedThumbKey));
});

test('含底線的原圖正確推導縮圖，引用檢查保留完整檔名', () => {
  assert.equal(thumbKeyFor(migratedKey), migratedThumbKey);
  assert.deepEqual(objectReferenceKeys(migratedKey), [migratedKey]);
  const references = objectReferenceKeys(migratedThumbKey);
  assert.ok(references.includes(migratedKey));
  assert.ok(references.includes(migratedThumbKey));
  assert.ok(references.includes(migratedKey.replace(/\.webp$/, '.JpG')));
});

test('僅將結尾為 _thumb.webp 的 key 視為縮圖', () => {
  for (const key of ['trips/a/day1/id_thumb_more.webp', 'trips/a/day1/id_thumb.jpg']) {
    assert.ok(isPhotoObjectKey(key));
    assert.deepEqual(objectReferenceKeys(key), [key]);
    assert.equal(thumbKeyFor(key), key.replace(/\.[^/.]+$/, '_thumb.webp'));
  }
});
