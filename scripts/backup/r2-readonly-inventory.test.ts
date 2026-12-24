import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCredentials, summarize, planCapacity, sniff, classify } from './r2-readonly-inventory.mjs';

const good = 'R2_ACCESS_KEY_ID=fakeid\nR2_SECRET_ACCESS_KEY="fakesecret"\nR2_ENDPOINT=https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com\nR2_BUCKET_NAME=demo-bucket\n';

test('parses the 4-line encrypted credential format without shell semantics', () => {
  const v = parseCredentials(good);
  assert.equal(v.R2_SECRET_ACCESS_KEY, 'fakesecret');
  assert.equal(v.R2_BUCKET_NAME, 'demo-bucket');
});

test('rejects missing, extra, duplicate keys, bad endpoint and bucket paths; errors never echo values', () => {
  assert.throws(() => parseCredentials(good.replace(/R2_BUCKET_NAME=.*\n/, '')), /Missing credential configuration/);
  assert.throws(() => parseCredentials(`${good}EXTRA=1\n`), /Unexpected keys/);
  assert.throws(() => parseCredentials(`${good}R2_BUCKET_NAME=x2x\n`), /Duplicate/);
  assert.throws(() => parseCredentials(good.replace('https://', 'http://')), /must be https/);
  assert.throws(() => parseCredentials(good.replace('.com', '.com/demo-bucket')), /bucket path/);
  assert.throws(() => parseCredentials('R2_ACCESS_KEY_ID=$(whoami-canary)\nnot a pair'), (e: Error) => !e.message.includes('canary'));
});

test('summary aggregates kinds, orphans and never contains object keys', () => {
  const objs = [
    { key: 'trips/t1/day1/a.jpg', size: 100, etag: 'x', lastModified: '2026-03-01T00:00:00Z' },
    { key: 'trips/t1/day1/a_thumb.webp', size: 10, etag: 'y', lastModified: '2026-03-02T00:00:00Z' },
    { key: 'trips/t2/day2/b.png', size: 200, etag: 'z-2', lastModified: '2026-11-01T00:00:00Z' },
    { key: 'trips/t2/day2/c_thumb.webp', size: 5, etag: 'w', lastModified: '2026-11-01T00:00:00Z' },
    { key: 'trips/t2/day3/v.mp4', size: 1000, etag: 'v', lastModified: '2026-11-01T00:00:00Z' },
    { key: 'covers/odd.bin', size: 0, etag: '', lastModified: null },
  ];
  const s = summarize(objs);
  assert.equal(s.objects, 6);
  assert.equal(s.bytes, 1315);
  assert.equal(s.maxObjectBytes, 1000);
  assert.equal(s.byKind.thumbnail.count, 2);
  assert.equal(s.byKind.video.count, 1);
  assert.equal(s.byKind.other.count, 1);
  assert.equal(s.thumbnailsWithoutOriginal, 1);
  assert.equal(s.imagesWithoutThumbnail, 1);
  assert.equal(s.nonConformingKeys, 1);
  assert.equal(s.multipartEtags, 1);
  assert.equal(s.zeroByteObjects, 1);
  assert.equal(s.distinctTripPrefixes, 2);
  assert.equal(s.lastModifiedRange, '2026-03 .. 2026-11');
  const text = JSON.stringify(s);
  for (const o of objs) assert.ok(!text.includes(o.key));
  assert.ok(!text.includes('t1') && !text.includes('odd'));
});

test('capacity plan keeps 50 GiB reserve on D:', () => {
  const G = 1024 ** 3;
  assert.equal(planCapacity(2 * G, 78 * G).sufficient, true);
  assert.equal(planCapacity(20 * G, 78 * G).sufficient, false);
});

test('content sniffing and classification', () => {
  assert.equal(sniff(Buffer.from([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0])), 'jpeg');
  assert.equal(sniff(Buffer.from('RIFF0000WEBPVP8 ', 'latin1')), 'webp');
  assert.equal(sniff(Buffer.from('0000ftypisom0000', 'latin1')), 'iso-bmff');
  assert.equal(classify('trips/x/day0/a_thumb.webp').kind, 'thumbnail');
});

test('module has no cloud write/delete/admin code paths', () => {
  const src = readFileSync(new URL('./r2-readonly-inventory.mjs', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const banned of ['PutObject', 'DeleteObject', 'CopyObject', 'ListBuckets', 'PutBucket', 'DeleteBucket', 'GetBucketCors', 'eval(']) {
    assert.ok(!src.includes(banned), banned);
  }
});
