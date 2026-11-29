import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldInterceptClick, selectTransitionKind } from './navigation.ts';

const click = { button: 0, defaultPrevented: false };
const origin = 'https://travel.example';

test('一般內部連結與同源絕對網址可攔截', () => {
  assert.equal(shouldInterceptClick(click, '/trip/1', '/', origin), true);
  assert.equal(shouldInterceptClick(click, `${origin}/members`, '/', origin), true);
});

test('保留修飾鍵、其他按鈕、目標視窗與下載行為', () => {
  for (const extra of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { defaultPrevented: true }, { target: '_blank' }, { target: 'report' }, { download: true }]) {
    assert.equal(shouldInterceptClick({ ...click, ...extra }, '/members', '/', origin), false);
  }
});

test('外部、特殊協定、目前路徑與雜湊不做頁面轉場', () => {
  for (const href of ['https://external.example/', 'mailto:a@example.com', 'javascript:void(0)', '/?sort=new', '/#trip', '#trip', '/', 'http://[']) {
    assert.equal(shouldInterceptClick(click, href, '/', origin), false);
  }
  assert.equal(shouldInterceptClick(click, '/members/', '/members', origin), false);
});

test('只有首頁開啟旅程明細預設使用封面轉場，明確指定優先', () => {
  assert.equal(selectTransitionKind('/', '/trip/abc'), 'trip-open');
  assert.equal(selectTransitionKind('/', '/trip/abc/plan'), 'page');
  assert.equal(selectTransitionKind('/members', '/trip/abc'), 'page');
  assert.equal(selectTransitionKind('/', '/trip/abc', 'page'), 'page');
});
