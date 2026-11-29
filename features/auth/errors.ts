// 不將外部錯誤描述直接顯示給使用者，避免洩漏服務細節。
export function authErrorMessage(error: unknown): string {
  const fields = typeof error === 'object' && error !== null
    ? error as Record<string, unknown>
    : { message: error };
  const detail = [fields.message, fields.code, fields.error, fields.error_description]
    .filter((value): value is string => typeof value === 'string').join(' ').toLowerCase();

  if (/unsupported provider|provider is not enabled/.test(detail)) return 'Google 登入尚未在後台啟用';
  if (/access_denied|user.?cancel|user denied/.test(detail)) return '登入已取消，請再試一次';
  if (/rate.?limit|too many requests|over_.*limit/.test(detail)) return '登入請求過於頻繁，請稍後再試';
  if (/otp_expired|expired|invalid.*link/.test(detail)) return '登入連結已失效，請重新登入';
  if (/failed to fetch|network|load failed/.test(detail)) return '網路連線失敗，請檢查連線後重試';
  return '登入失敗，請稍後再試';
}

// 僅清除錯誤欄位；成功回呼的 token、其他查詢參數與一般錨點不受影響。
export function parseOAuthErrorUrl(href: string): { message: string; cleanedUrl: string } | null {
  let url: URL;
  try { url = new URL(href); } catch { return null; }
  const hash = new URLSearchParams(url.hash.slice(1));
  const sources = [url.searchParams, hash];
  if (!sources.some((params) => params.has('error') || params.has('error_description'))) return null;

  const detail = sources.flatMap((params) =>
    ['error', 'error_description', 'error_code'].flatMap((key) => params.getAll(key)),
  ).join(' ');
  const hashHasError = hash.has('error') || hash.has('error_description') || hash.has('error_code');
  for (const params of sources) {
    for (const key of ['error', 'error_description', 'error_code']) params.delete(key);
  }
  if (hashHasError) url.hash = hash.toString();
  return { message: authErrorMessage(detail), cleanedUrl: `${url.pathname}${url.search}${url.hash}` };
}
