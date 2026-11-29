import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignColumns, aspectRatio } from './masonry.ts';

test('依序分配，等高時先選左欄', () => {
  assert.deepEqual(assignColumns([undefined, undefined, undefined, undefined, undefined], 3), [0, 1, 2, 0, 1]);
});
test('使用已知比例估高，未知或無效比例回退 4:3', () => {
  assert.equal(aspectRatio(0, 10), 4 / 3);
  assert.equal(aspectRatio(Infinity, 10), 4 / 3);
  assert.equal(aspectRatio(600, 800), .75);
  assert.deepEqual(assignColumns([.5, 2, 1, 1], 2), [0, 1, 1, 1]);
});
test('大量照片不遺漏且可依新欄數重新配置', () => {
  const ratios = Array.from({ length: 501 }, () => undefined);
  const result = assignColumns(ratios, 4);
  assert.equal(result.length, 501);
  assert.deepEqual(result.slice(0, 8), [0, 1, 2, 3, 0, 1, 2, 3]);
  assert.deepEqual(assignColumns(ratios.slice(0, 4), 2), [0, 1, 0, 1]);
});
test('空清單與不合法輸入有明確結果', () => {
  assert.deepEqual(assignColumns([], 2), []);
  assert.deepEqual(assignColumns([0, NaN, -1, Infinity], 2), [0, 1, 0, 1]);
  assert.throws(() => assignColumns([], 0), RangeError);
  assert.throws(() => assignColumns([], 1.5), RangeError);
});
