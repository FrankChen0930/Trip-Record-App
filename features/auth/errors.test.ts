import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authErrorMessage, parseOAuthErrorUrl } from './errors.ts';

test('未啟用 Google provider 時提供後台設定提示', () => {
  for (const message of ['Unsupported provider: google', 'Provider is not enabled', 'Unsupported provider: provider is not enabled']) {
    assert.equal(authErrorMessage({ message }), 'Google 登入尚未在後台啟用');
  }
});

test('取消、過期、限流與網路錯誤提供繁中提示', () => {
  assert.equal(authErrorMessage({ code: 'access_denied' }), '登入已取消，請再試一次');
  assert.equal(authErrorMessage(new Error('Email rate limit exceeded')), '登入請求過於頻繁，請稍後再試');
  assert.equal(authErrorMessage({ code: 'otp_expired' }), '登入連結已失效，請重新登入');
  assert.equal(authErrorMessage(new TypeError('Failed to fetch')), '網路連線失敗，請檢查連線後重試');
});

test('未知錯誤不直接顯示外部內容', () => {
  for (const error of [undefined, null, {}, '<script>secret</script>', new Error('private server details')]) {
    assert.equal(authErrorMessage(error), '登入失敗，請稍後再試');
  }
});

test('query 錯誤解碼並清除，保留其他參數與錨點', () => {
  const result = parseOAuthErrorUrl('https://example.com/login?keep=a&error=server_error&error_description=Unsupported+provider&error_code=400#photos');
  assert.deepEqual(result, {
    message: 'Google 登入尚未在後台啟用',
    cleanedUrl: '/login?keep=a#photos',
  });
});

test('hash 錯誤只出現一次，清除後重新解析不再回報', () => {
  const result = parseOAuthErrorUrl('https://example.com/?day=2#error=access_denied&error_description=User%20cancelled&keep=yes');
  assert.deepEqual(result, { message: '登入已取消，請再試一次', cleanedUrl: '/?day=2#keep=yes' });
  assert.equal(parseOAuthErrorUrl(`https://example.com${result!.cleanedUrl}`), null);
});

test('同時清除 query 與 hash 的錯誤欄位，保留 session 參數', () => {
  assert.deepEqual(parseOAuthErrorUrl('https://example.com/?error=server_error&keep=1#error_description=provider+is+not+enabled&error_code=400&access_token=untouched'), {
    message: 'Google 登入尚未在後台啟用',
    cleanedUrl: '/?keep=1#access_token=untouched',
  });
});

test('單獨描述、空錯誤與重複錯誤參數也能安全清除', () => {
  assert.equal(parseOAuthErrorUrl('https://example.com/#error_description=provider%20is%20not%20enabled')?.message, 'Google 登入尚未在後台啟用');
  assert.deepEqual(parseOAuthErrorUrl('https://example.com/?error=&error=unknown'), { message: '登入失敗，請稍後再試', cleanedUrl: '/' });
  assert.equal(parseOAuthErrorUrl('https://example.com/#error_description=%E0%A4%A')?.message, '登入失敗，請稍後再試');
});

test('正常網址與成功回呼保持不變，無效網址不拋錯', () => {
  for (const url of ['invalid', 'https://example.com/#photos', 'https://example.com/?code=valid#access_token=valid&refresh_token=valid']) {
    assert.equal(parseOAuthErrorUrl(url), null);
  }
});
