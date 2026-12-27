/** @supabase/ssr's base64url UTF-8 session cookie format and chunk convention. */
export function sessionCookies(session, origin = 'http://127.0.0.1:3200') {
  if (origin !== 'http://127.0.0.1:3200' || !session?.access_token || !session?.refresh_token || !session?.user?.id || !Number.isFinite(session.expires_at)) throw new Error('LOCAL_PERF_SESSION');
  const name = 'sb-127-auth-token', value = 'base64-' + Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const chunks = value.match(/.{1,3180}/g);
  return chunks.map((value, n) => ({ name: chunks.length === 1 ? name : `${name}.${n}`, value,
    domain: '127.0.0.1', path: '/', httpOnly: false, secure: false, sameSite: /** @type {'Lax'} */ ('Lax'), expires: session.expires_at }));
}

/** Decode only a plain receipt action result; retain no Flight text in evidence. */
export function actionReceipt(text) {
  for (const line of String(text).split('\n')) {
    const value = line.replace(/^[0-9a-f]+:/, '');
    try {
      const result = JSON.parse(value);
      if (result?.ok === true && typeof result.data?.batchId === 'string' && Array.isArray(result.data?.createdIds)) return result.data;
    } catch { /* Other Flight chunks are not action receipts. */ }
  }
  throw new Error('LOCAL_PERF_ACTION_RECEIPT_NOT_FOUND');
}
