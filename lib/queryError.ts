// Preserve the HTTP status: PostgREST may omit its code when the Data API is disabled.
export function queryError(error: unknown, status?: number): Error & { status?: number; code?: string } {
  const details = error && typeof error === 'object' ? error : {};
  const message = 'message' in details ? String(details.message) : '資料載入失敗';
  return Object.assign(new Error(message), details, { status });
}
