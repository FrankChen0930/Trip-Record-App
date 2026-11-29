import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectMapProvider, getFitView, markerPresentation } from './mapHelpers.ts';

test('缺少金鑰、載入或驗證失敗皆使用 OSM，載入中保留等待狀態', () => {
  assert.equal(selectMapProvider('', 'ready'), 'leaflet');
  assert.equal(selectMapProvider(undefined, 'ready'), 'leaflet');
  assert.equal(selectMapProvider('   ', 'ready'), 'leaflet');
  assert.equal(selectMapProvider('key', 'error'), 'leaflet');
  assert.equal(selectMapProvider('key', 'loading'), 'loading');
  assert.equal(selectMapProvider('key', 'idle'), 'loading');
  assert.equal(selectMapProvider('key', 'ready'), 'google');
});

test('空清單不移動視野，單點使用 15 級，多點保留座標供跨日界線 bounds 計算', () => {
  assert.equal(getFitView([]), null);
  assert.deepEqual(getFitView([{ lat: 25, lng: 121 }]), { kind: 'center', center: { lat: 25, lng: 121 }, zoom: 15 });
  assert.deepEqual(getFitView([{ lat: 10, lng: 179 }, { lat: 12, lng: -179 }]), {
    kind: 'bounds', points: [{ lat: 10, lng: 179 }, { lat: 12, lng: -179 }], padding: 48, maxZoom: 15,
  });
});

test('標記保留編號零、自訂色及讀屏名稱，未編號顯示小圓點', () => {
  assert.deepEqual(markerPresentation({ name: '車站', number: 0, color: '#123456' }), {
    color: '#123456', label: '0', size: 28, accessibleLabel: '第 0 站 車站',
  });
  assert.deepEqual(markerPresentation({ name: '<地點>' }), {
    color: '#1D9E75', label: '', size: 14, accessibleLabel: '<地點>',
  });
});
