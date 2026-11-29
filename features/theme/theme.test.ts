import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_THEMES, parseTheme, THEME_STORAGE_KEY } from './theme.ts';

test('只接受三個完整主題值，其餘回退晴空公路', () => {
  for (const theme of ['sky', 'postcard', 'aurora']) assert.equal(parseTheme(theme), theme);
  for (const raw of [null, undefined, '', 'dark', 'SKY', ' sky ', '__proto__', 1, {}, '"aurora"']) {
    assert.equal(parseTheme(raw), 'sky');
  }
});

test('三個主題有固定順序、繁中名稱及共用儲存鍵', () => {
  assert.equal(THEME_STORAGE_KEY, 'app-theme');
  assert.deepEqual(APP_THEMES.map(({ id, label }) => [id, label]), [
    ['sky', '晴空公路'], ['postcard', '明信片牆'], ['aurora', '夜行極光'],
  ]);
});

test('首屏腳本在有效值、無效值及儲存被拒時皆設定安全主題', async () => {
  const { runInNewContext } = await import('node:vm');
  const { THEME_INIT_SCRIPT } = await import('./theme.ts');
  for (const raw of ['sky', 'postcard', 'aurora', null, 'dark', '</script>']) {
    const document = { documentElement: { dataset: {} as Record<string, string> } };
    runInNewContext(THEME_INIT_SCRIPT, { document, localStorage: { getItem: () => raw } });
    assert.equal(document.documentElement.dataset.appTheme, parseTheme(raw));
  }
  const document = { documentElement: { dataset: {} as Record<string, string> } };
  runInNewContext(THEME_INIT_SCRIPT, {
    document,
    localStorage: { getItem() { throw new Error('儲存被拒'); } },
  });
  assert.equal(document.documentElement.dataset.appTheme, 'sky');
});
