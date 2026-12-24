#!/usr/bin/env node
// OWNER-RUN, READ-ONLY R2 inventory.
// - Credentials: GPG-encrypted KEY=VALUE file (R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
//   R2_ENDPOINT, R2_BUCKET_NAME). The passphrase is typed on this TTY (echo off) and passed to gpg
//   via fd 3; decrypted text stays in memory, is parsed without source/eval and is never written.
// - Cloud calls: ListObjectsV2 (all pages) + a few ranged GetObject reads on the configured bucket.
//   No ListBuckets, no CORS/lifecycle queries, no Put/Copy/Delete code path exists in this file.
// - Console output: aggregates only (counts, bytes, extensions). Object keys go ONLY to a private
//   manifest (mode 0600) under the backup root, needed later for resumable download/reconcile.
//
// Usage (WSL interactive terminal):
//   node scripts/backup/r2-readonly-inventory.mjs \
//     [--credentials ~/.config/trip-record-backup/r2-credentials.gpg] [--out ~/trip-record-backups/r2] [--samples 8]
import { spawn, execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { mkdirSync, writeFileSync, createWriteStream, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { S3Client, ListObjectsV2Command, GetObjectCommand } from '@aws-sdk/client-s3';

const RESERVE_BYTES = 50 * 1024 ** 3; // keep at least 50 GiB free on Windows D:
const REQUIRED = ['R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_ENDPOINT', 'R2_BUCKET_NAME'];
const fail = (msg) => { console.error(`STOP | ${msg}`); process.exit(1); };
const gib = (n) => `${(n / 1024 ** 3).toFixed(2)} GiB`;
const mib = (n) => `${(n / 1024 ** 2).toFixed(2)} MiB`;

export function parseArgs(argv) {
  const opts = {
    credentials: join(homedir(), '.config/trip-record-backup/r2-credentials.gpg'),
    out: join(homedir(), 'trip-record-backups/r2'),
    samples: 8,
  };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (flag === '--credentials') opts.credentials = resolve(value);
    else if (flag === '--out') opts.out = resolve(value);
    else if (flag === '--samples') opts.samples = Math.max(0, Math.min(50, Number.parseInt(value, 10) || 0));
    else fail(`Unknown option ${flag}`);
  }
  return opts;
}

// Strict KEY=VALUE parser: no shell semantics, no expansion. Values are never echoed.
export function parseCredentials(text) {
  const values = {};
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!m) throw new Error('Credentials file has a line that is not KEY=VALUE');
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (m[1] in values) throw new Error(`Duplicate key ${m[1]}`);
    values[m[1]] = value;
  }
  for (const key of REQUIRED) if (!values[key]) throw new Error(`Missing ${key}`);
  const extra = Object.keys(values).filter((k) => !REQUIRED.includes(k));
  if (extra.length) throw new Error(`Unexpected keys: ${extra.join(', ')}`);
  let url;
  try { url = new URL(values.R2_ENDPOINT); } catch { throw new Error('R2_ENDPOINT is not a URL'); }
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.r2.cloudflarestorage.com')) throw new Error('R2_ENDPOINT must be https://<account>.r2.cloudflarestorage.com');
  if (url.pathname !== '/' && url.pathname !== '') throw new Error('R2_ENDPOINT must not include a bucket path');
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(values.R2_BUCKET_NAME)) throw new Error('R2_BUCKET_NAME invalid');
  return values;
}

function readPassphrase(prompt) {
  return new Promise((resolvePass, reject) => {
    const input = process.stdin;
    if (!input.isTTY || !process.stderr.isTTY) return reject(new Error('Run in an interactive WSL terminal (no pipes)'));
    process.stderr.write(prompt);
    input.setRawMode(true);
    input.resume();
    let buf = '';
    const done = (err) => { input.setRawMode(false); input.pause(); input.removeListener('data', onData); process.stderr.write('\n'); if (err) reject(err); else resolvePass(buf); };
    const onData = (chunk) => {
      for (const ch of chunk.toString('utf8')) {
        if (ch === '\u0003') return done(new Error('Cancelled'));
        if (ch === '\r' || ch === '\n') return buf ? done() : done(new Error('Empty passphrase'));
        if (ch === '\u007f' || ch === '\b') buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    input.on('data', onData);
  });
}

function gpgDecrypt(file, passphrase) {
  return new Promise((resolveText, reject) => {
    const child = spawn('gpg', ['--no-options', '--batch', '--no-tty', '--quiet', '--no-symkey-cache',
      '--pinentry-mode', 'loopback', '--passphrase-fd', '3', '--decrypt', file], { stdio: ['ignore', 'pipe', 'ignore', 'pipe'] });
    const chunks = [];
    child.stdout.on('data', (c) => chunks.push(c));
    child.on('error', () => reject(new Error('gpg could not be started')));
    child.on('close', (code) => {
      const buf = Buffer.concat(chunks);
      const text = buf.toString('utf8');
      buf.fill(0);
      for (const c of chunks) c.fill(0);
      if (code === 0) resolveText(text); else reject(new Error('gpg decryption failed (wrong passphrase or damaged file)'));
    });
    child.stdio[3].end(`${passphrase}\n`);
  });
}

export function classify(key) {
  const ext = (/\.([A-Za-z0-9]{1,8})$/.exec(key)?.[1] ?? '(none)').toLowerCase();
  const conforming = /^trips\/[\w-]{1,64}\/day(?:0|[1-9]\d?)\/[A-Za-z0-9_-]+(?:_thumb)?\.(?:webp|jpg|jpeg|png|gif|mp4|mov)$/i.test(key);
  const thumb = /_thumb\.webp$/i.test(key);
  const kind = thumb ? 'thumbnail' : /^(mp4|mov)$/.test(ext) ? 'video' : /^(webp|jpg|jpeg|png|gif|heic|heif)$/.test(ext) ? 'image' : 'other';
  return { ext, kind, conforming, tripPrefix: conforming ? key.split('/')[1] : null };
}

export function summarize(objects) {
  const s = { objects: objects.length, bytes: 0, maxObjectBytes: 0, byKind: {}, byExtension: {}, nonConformingKeys: 0,
    multipartEtags: 0, distinctTripPrefixes: 0, lastModifiedRange: null, thumbnailsWithoutOriginal: 0, imagesWithoutThumbnail: 0, zeroByteObjects: 0 };
  const trips = new Set();
  const bases = new Set();
  const thumbBases = new Set();
  let min = null, max = null;
  for (const o of objects) {
    const c = classify(o.key);
    s.bytes += o.size;
    s.maxObjectBytes = Math.max(s.maxObjectBytes, o.size);
    if (o.size === 0) s.zeroByteObjects++;
    (s.byKind[c.kind] ??= { count: 0, bytes: 0 }); s.byKind[c.kind].count++; s.byKind[c.kind].bytes += o.size;
    (s.byExtension[c.ext] ??= { count: 0, bytes: 0 }); s.byExtension[c.ext].count++; s.byExtension[c.ext].bytes += o.size;
    if (!c.conforming) s.nonConformingKeys++;
    if (c.tripPrefix) trips.add(c.tripPrefix);
    if (o.etag && o.etag.includes('-')) s.multipartEtags++;
    const base = o.key.replace(/(_thumb)?\.[^/.]+$/, '');
    if (c.kind === 'thumbnail') thumbBases.add(base); else bases.add(base);
    if (o.lastModified) { const m = o.lastModified.slice(0, 7); if (!min || m < min) min = m; if (!max || m > max) max = m; }
  }
  for (const b of thumbBases) if (!bases.has(b)) s.thumbnailsWithoutOriginal++;
  for (const o of objects) {
    const c = classify(o.key);
    if (c.kind === 'image' && !thumbBases.has(o.key.replace(/\.[^/.]+$/, ''))) s.imagesWithoutThumbnail++;
  }
  s.distinctTripPrefixes = trips.size;
  s.lastModifiedRange = min ? `${min} .. ${max}` : null;
  return s;
}

const MAGIC = [
  ['jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['png', (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))],
  ['gif', (b) => b.subarray(0, 4).toString('latin1') === 'GIF8'],
  ['webp', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
  ['iso-bmff', (b) => b.subarray(4, 8).toString('latin1') === 'ftyp'], // mp4/mov/heic
];
export function sniff(bytes) { return MAGIC.find(([, test]) => bytes.length >= 12 && test(bytes))?.[0] ?? 'unknown'; }
const expectedFamily = { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', gif: 'gif', webp: 'webp', mp4: 'iso-bmff', mov: 'iso-bmff', heic: 'iso-bmff', heif: 'iso-bmff' };

// Peak disk: raw download (S) + encrypted chunks (~S, media is incompressible) + 2% gpg/tar overhead + 1 GiB margin.
export function planCapacity(totalBytes, freeBytes) {
  const peak = Math.ceil(totalBytes * 2.02) + 1024 ** 3;
  const final = Math.ceil(totalBytes * 1.02);
  const usable = Math.max(0, freeBytes - RESERVE_BYTES);
  return { peakBytes: peak, finalEncryptedBytes: final, freeBytes, reserveBytes: RESERVE_BYTES, usableBytes: usable, sufficient: peak <= usable };
}

function windowsDFree() {
  try {
    const out = execFileSync('df', ['-Pk', '/mnt/d'], { encoding: 'utf8' }).trim().split('\n').pop().split(/\s+/);
    const kb = Number(out[3]);
    return Number.isFinite(kb) ? kb * 1024 : null;
  } catch { return null; }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  process.umask(0o077);
  try { statSync(opts.credentials); } catch { fail(`Credentials file not found: ${opts.credentials}`); }
  const freeBytes = windowsDFree();
  if (freeBytes === null) fail('Cannot read free space of Windows D: (/mnt/d). Is it mounted?');
  if (freeBytes <= RESERVE_BYTES) fail(`Windows D: has only ${gib(freeBytes)} free; 50 GiB must stay free.`);

  let creds;
  {
    const passphrase = await readPassphrase('R2 憑證檔 GPG 密語（輸入時不顯示）：').catch((e) => fail(e.message));
    const text = await gpgDecrypt(opts.credentials, passphrase).catch((e) => fail(e.message));
    try { creds = parseCredentials(text); } catch (e) { fail(`Credentials format: ${e.message}`); }
  }
  const bucket = creds.R2_BUCKET_NAME;
  const client = new S3Client({
    region: 'auto', endpoint: creds.R2_ENDPOINT, forcePathStyle: true, maxAttempts: 3,
    credentials: { accessKeyId: creds.R2_ACCESS_KEY_ID, secretAccessKey: creds.R2_SECRET_ACCESS_KEY },
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
  });
  creds.R2_SECRET_ACCESS_KEY = ''; creds.R2_ACCESS_KEY_ID = '';

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const dir = join(opts.out, `inventory-${stamp}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const manifestPath = join(dir, 'manifest.jsonl');
  const manifest = createWriteStream(manifestPath, { mode: 0o600 });

  console.log('Trip Record | R2 唯讀盤點：ListObjectsV2（全部分頁）+ 少量抽樣讀取。不寫入、不刪除、不改設定。');
  const objects = [];
  let token, pages = 0;
  try {
    do {
      const res = await client.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token, MaxKeys: 1000 }));
      pages++;
      for (const o of res.Contents ?? []) {
        const rec = { key: o.Key, size: o.Size ?? 0, etag: (o.ETag ?? '').replaceAll('"', ''), lastModified: o.LastModified?.toISOString() ?? null };
        objects.push(rec);
        manifest.write(`${JSON.stringify(rec)}\n`);
      }
      token = res.IsTruncated ? res.NextContinuationToken : undefined;
      if (pages % 5 === 0) process.stderr.write(`  已列出 ${objects.length} 個物件…\n`);
    } while (token);
  } catch (e) {
    manifest.end();
    fail(`ListObjectsV2 failed (${e.name ?? 'error'}${e.$metadata?.httpStatusCode ? `, HTTP ${e.$metadata.httpStatusCode}` : ''}). Check endpoint/bucket and that the token has Object Read on this bucket.`);
  }
  await new Promise((r) => manifest.end(r));

  const summary = summarize(objects);
  const sampling = { requested: Math.min(opts.samples, objects.length), readable: 0, contentMatchesExtension: 0, failures: 0 };
  const pool = objects.filter((o) => o.size > 0);
  const picks = new Set();
  while (picks.size < Math.min(sampling.requested, pool.length)) picks.add(randomInt(pool.length));
  for (const i of picks) {
    const o = pool[i];
    try {
      const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: o.key, Range: 'bytes=0-31' }));
      const bytes = Buffer.from(await res.Body.transformToByteArray());
      sampling.readable++;
      const ext = classify(o.key).ext;
      if (expectedFamily[ext] && expectedFamily[ext] === sniff(bytes)) sampling.contentMatchesExtension++;
    } catch { sampling.failures++; }
  }

  const capacity = planCapacity(summary.bytes, freeBytes);
  // Cloudflare R2 public pricing (verify on the official page): egress free; Class A (List) 1M/month free;
  // Class B (Get/Head) 10M/month free; storage 10 GB-month free. Backups do not add stored bytes in R2.
  const operations = { inventoryListCalls: pages, inventorySampleGets: sampling.readable + sampling.failures,
    fullBackupGetsEstimate: objects.length, fullBackupListCallsEstimate: pages };
  const report = { generatedAt: new Date().toISOString(), readOnly: true, summary, sampling, capacity, operations };
  writeFileSync(join(dir, 'summary.json'), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });

  console.log('\n=== 物件統計 ===');
  console.log(`物件總數：${summary.objects}　總容量：${gib(summary.bytes)}（${summary.bytes} bytes）　最大物件：${mib(summary.maxObjectBytes)}`);
  console.log(`分類：${Object.entries(summary.byKind).map(([k, v]) => `${k} ${v.count} 個/${mib(v.bytes)}`).join('；')}`);
  console.log(`副檔名：${Object.entries(summary.byExtension).sort((a, b) => b[1].count - a[1].count).map(([k, v]) => `${k} ${v.count}`).join('、')}`);
  console.log(`不符合 APP key 規則：${summary.nonConformingKeys}　0 byte：${summary.zeroByteObjects}　multipart ETag：${summary.multipartEtags}`);
  console.log(`旅程前綴數：${summary.distinctTripPrefixes}　最後修改月份範圍：${summary.lastModifiedRange ?? '-'}`);
  console.log(`縮圖找不到原檔：${summary.thumbnailsWithoutOriginal}　圖片沒有縮圖：${summary.imagesWithoutThumbnail}`);
  console.log('（資料庫 trip_photos 與物件的對照需另以 DB 備份比對；物件數不等於照片筆數。）');
  console.log('\n=== 抽樣讀取 ===');
  console.log(`抽樣 ${sampling.requested}：可讀 ${sampling.readable}、內容與副檔名相符 ${sampling.contentMatchesExtension}、失敗 ${sampling.failures}`);
  console.log('\n=== 完整備份容量估算（Windows D:）===');
  console.log(`D: 可用 ${gib(capacity.freeBytes)}，保留 50 GiB 後可用 ${gib(capacity.usableBytes)}`);
  console.log(`尖峰需求 ≈ ${gib(capacity.peakBytes)}（原檔 + 加密分塊 + 餘裕）；完成後加密備份 ≈ ${gib(capacity.finalEncryptedBytes)}`);
  console.log(capacity.sufficient ? 'PASS | 空間足夠。' : 'STOP | 空間不足，請勿執行完整備份。');
  console.log('\n=== 費用估算（依 Cloudflare 公開價目，請以官方頁面為準）===');
  console.log(`本次盤點：List ${operations.inventoryListCalls} 次（Class A）、Get ${operations.inventorySampleGets} 次（Class B）。`);
  console.log(`完整備份約需 Get ${operations.fullBackupGetsEstimate} 次（Class B，每月 1,000 萬次免費）＋ List ${operations.fullBackupListCallsEstimate} 次；R2 下載流量免費。`);
  console.log('預估在免費額度內（實際以帳單為準；本月其他用量無法由唯讀憑證得知）。');
  console.log(`\n私人輸出（含物件 key，勿上傳或貼到對話）：${dir}`);
  console.log('PASS | 唯讀盤點完成。');
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => fail(e?.message ?? 'Unexpected error'));
