import assert from 'node:assert/strict';
import { test } from 'node:test';
import { desktopBounds, clampDesktop, stepSize, readPanelSizes } from './panelSizes.ts';

test('桌面保留行程最小寬度並限制地圖與備選池', () => {
  const sizes = clampDesktop({ map: 0.9, bucket: 500 }, 1200);
  assert.equal(sizes.bucket, 420);
  assert.equal(sizes.map, (1200 - 24 - 420 - 320) / 1200);
  assert.deepEqual(clampDesktop({ map: 0, bucket: 0 }, 1200), { map: 0.25, bucket: 200 });
});

test('窄容器及視窗縮放後仍有可行限制', () => {
  for (const width of [500, 800, 1000, 1600]) {
    const bounds = desktopBounds(width, 420, 0.75);
    const sizes = clampDesktop({ map: 0.75, bucket: 420 }, width);
    assert.ok(sizes.map >= 0.25 && sizes.map <= 0.75);
    assert.ok(bounds.width - sizes.map * bounds.width - sizes.bucket - 24 >= 320 - 1e-8);
    assert.ok(bounds.bucket.max >= 200);
  }
});

test('方向鍵每次 2%，Home / End 與超界步進', () => {
  assert.equal(stepSize(38, 'ArrowDown', 20, 70, 2), 40);
  assert.equal(stepSize(38, 'ArrowUp', 20, 70, 2), 36);
  assert.equal(stepSize(69, 'ArrowDown', 20, 70, 2), 70);
  assert.equal(stepSize(38, 'Home', 20, 70, 2), 20);
  assert.equal(stepSize(38, 'End', 20, 70, 2), 70);
  assert.equal(stepSize(38, 'Tab', 20, 70, 2), null);
  assert.equal(stepSize(0.5, 'ArrowRight', 0.25, 0.75, 0.02), 0.52);
  assert.equal(stepSize(256, 'ArrowLeft', 200, 420, 24), 232);
  assert.equal(stepSize(210, 'ArrowLeft', 200, 420, 24), 200);
});

test('儲存值驗證、損壞 JSON 及非有限值回復預設', () => {
  assert.deepEqual(readPanelSizes('{'), { map: 0.28, bucket: 360, mobile: 38 });
  assert.deepEqual(readPanelSizes('{"map":null,"bucket":"300","mobile":999}'), { map: 0.28, bucket: 360, mobile: 70 });
  assert.deepEqual(readPanelSizes('{"map":0.5,"bucket":300,"mobile":30}'), { map: 0.5, bucket: 300, mobile: 30 });
});

test('備選池方向鍵隨分隔線移動，Home / End 仍取尺寸最小／最大值', () => {
  assert.equal(stepSize(256, 'ArrowLeft', 200, 420, 24, true), 280);
  assert.equal(stepSize(256, 'ArrowRight', 200, 420, 24, true), 232);
  assert.equal(stepSize(410, 'ArrowLeft', 200, 420, 24, true), 420);
  assert.equal(stepSize(210, 'ArrowRight', 200, 420, 24, true), 200);
  assert.equal(stepSize(256, 'Home', 200, 420, 24, true), 200);
  assert.equal(stepSize(256, 'End', 200, 420, 24, true), 420);
  assert.equal(stepSize(256, 'Tab', 200, 420, 24, true), null);
});

test('new default makes room for two board days while preserving saved candidate widths', () => {
  const defaults = readPanelSizes(null);
  assert.ok(defaults.bucket >= 340);
  const sizes = clampDesktop(defaults, 1440);
  assert.ok(1440 - sizes.map * 1440 - sizes.bucket - 24 >= 80 + 192 * 2 + 24);
  assert.equal(readPanelSizes('{"bucket":256}').bucket, 256);
});
