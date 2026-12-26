import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walletCity, walletDate, walletDateTime, walletDuration, walletTime } from './wallet-time.ts';

test('wallet labels retain the local calendar and use Taiwan weekday and city names', () => {
  assert.equal(walletDateTime('2026-12-26T08:00:00', 'Asia/Taipei'), '12/26（六） 08:00 台北');
  assert.equal(walletDateTime('2026-12-27T00:30', 'Asia/Seoul'), '12/27（日） 00:30 首爾');
  assert.equal(walletDate('2028-02-29'), '02/29（二）');
  assert.equal(walletDate('2026-02-30'), '日期待確認');
  assert.equal(walletCity('America/Argentina/Buenos_Aires'), 'Buenos Aires');
  assert.equal(walletCity(null), '');
  assert.equal(walletTime(null), '時間未定');
  assert.equal(walletDateTime(null, null), '日期未定');
});

test('flight duration labels cover hours, minutes and zero', () => {
  assert.equal(walletDuration(150), '2 小時 30 分');
  assert.equal(walletDuration(120), '2 小時');
  assert.equal(walletDuration(30), '30 分');
  assert.equal(walletDuration(0), '0 分');
});
