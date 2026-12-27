import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { child } from './p4a2-run.mjs';
import { outputTail } from './p4a2-output.mjs';

test('output tail handles split secrets, split UTF8 and oversized unterminated lines', () => {
 const capture = text => {
  const tail = outputTail();
  for (const byte of Buffer.from(text)) tail.write(Buffer.from([byte]));
  return tail.finish();
 };
 const result = capture('合成 eyJsynthetic.payload.signature https://u:synthetic-pass@example.test/path\nrefresh_token=synthetic-refresh');
 assert.match(result.text, /合成 \[JWT\] \[URL_WITH_CREDENTIALS\]/);
 assert.match(result.text, /refresh_token=\[REDACTED\]/);
 assert.doesNotMatch(result.text, /synthetic|\uFFFD/);
 const oversized = capture('https://u:' + 'x'.repeat(20000));
 assert.equal(oversized.truncated, true);
 assert.equal(oversized.text, '[OVERSIZED_LINE_OMITTED]');
});

test('child failure keeps bounded, sanitized output across chunk and UTF8 boundaries', async () => {
 const directory = mkdtempSync(join(tmpdir(), 'p4a2-child-'));
 try {
  const code = await child(process.execPath, ['-e', `
   process.stdout.write('x'.repeat(40000) + '\\n');
   process.stdout.write('合成'.repeat(3000) + '\\n');
   process.stdout.write('PASS LOCAL_SYNTHETIC\\n');
   process.stderr.write('eyJsynthetic.');
   setTimeout(() => {
    process.stderr.write('payload.signature https://user:synthetic-password@example.test/path\\n');
    process.stderr.write('postgresql://u:synthetic-db@example.test/db "access_token": "synthetic-access"\\n');
    process.stderr.write('Authorization: Bearer synthetic-bearer\\n');
    process.stderr.write('SyntaxError: missing export assertRoundTarget\\nError: No tests found\\n');
    process.exitCode = 7;
   }, 20);
  `], { PATH: process.env.PATH }, directory);
  assert.equal(code, 7);
  const result = JSON.parse(readFileSync(join(directory, 'execution.json'), 'utf8'));
  assert.equal(result.exit_code, 7);
  assert.deepEqual(result.markers, ['PASS LOCAL_SYNTHETIC']);
  assert.match(result.stderr_tail.text, /SyntaxError: missing export assertRoundTarget\nError: No tests found/);
  assert.match(result.stdout_tail.text, /PASS LOCAL_SYNTHETIC/);
  assert.equal(result.stdout_tail.truncated, true);
  for (const tail of [result.stdout_tail, result.stderr_tail]) {
   assert.equal(tail.bytes, Buffer.byteLength(tail.text));
   assert.ok(tail.bytes <= 8192);
   assert.doesNotMatch(tail.text, /\uFFFD/);
  }
  assert.doesNotMatch(JSON.stringify(result), /eyJsynthetic|payload.signature|synthetic-password|synthetic-db|synthetic-access|synthetic-bearer/);
 } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('child spawn error still saves execution evidence and removes signal listeners', async () => {
 const directory = mkdtempSync(join(tmpdir(), 'p4a2-spawn-'));
 const before = ['SIGINT', 'SIGTERM'].map(s => process.listenerCount(s));
 try {
  assert.equal(await child('/nonexistent-p4a2-synthetic-command', [], {}, directory), 1);
  const result = JSON.parse(readFileSync(join(directory, 'execution.json'), 'utf8'));
  assert.equal(result.error_code, 'ENOENT');
  assert.equal(result.exit_code, 1);
  assert.deepEqual(['SIGINT', 'SIGTERM'].map(s => process.listenerCount(s)), before);
 } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('Playwright lists both devices in diagnostic and production modes without services', () => {
 const directory = mkdtempSync(join(tmpdir(), 'p4a2-loader-'));
 try {
  for (const mode of ['development-diagnostic', 'production']) for (const device of ['desktop-chromium', 'mobile-pixel']) {
   const result = spawnSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--config=playwright.p4a2.config.ts', '--list'], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PERF_MODE: mode, LOCAL_LAYER: 'p', LOCAL_APP_URL: 'http://127.0.0.1:3200', PERF_ROUND: '200-r1', LOCAL_PERF_DEVICE: device, PERF_OUTPUT: join(directory, `${mode}-${device}`) },
    encoding: 'utf8', timeout: 20_000, maxBuffer: 8192,
   });
   assert.ifError(result.error);
   assert.equal(result.status, 0, result.stderr || result.stdout);
   assert.match(result.stdout, /Total: 1 test in 1 file/);
   assert.ok(result.stdout.includes(`${mode} p 200-r1 ${device}`));
  }
  assert.deepEqual(readdirSync(directory), [], '--list must not create/overwrite attempt evidence');
 } finally { rmSync(directory, { recursive: true, force: true }); }
});
