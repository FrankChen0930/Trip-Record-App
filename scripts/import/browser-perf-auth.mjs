/** @supabase/ssr's base64url UTF-8 session cookie format and chunk convention. */
export function sessionCookies(session, origin = 'http://127.0.0.1:3200') {
  if (origin !== 'http://127.0.0.1:3200' || !session?.access_token || !session?.refresh_token || !session?.user?.id || !Number.isFinite(session.expires_at)) throw new Error('LOCAL_PERF_SESSION');
  const name = 'sb-127-auth-token', value = 'base64-' + Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const chunks = value.match(/.{1,3180}/g);
  return chunks.map((value, n) => ({ name: chunks.length === 1 ? name : `${name}.${n}`, value,
    domain: '127.0.0.1', path: '/', httpOnly: false, secure: false, sameSite: /** @type {'Lax'} */ ('Lax'), expires: session.expires_at }));
}

/** Decode byte-preserving APIResponse bodies or captured route buffers.
 * Chromium Response.body() is NOT byte-preserving for charset-less Flight:
 * Network.getResponseBody can return already misdecoded text. Do not use it.
 * @param {{ body: () => Promise<Buffer> }} response
 */
export async function flightResponseText(response) {
  return (await response.body()).toString('utf8');
}

/** One upstream request, no redirects/retries; preserve response headers/status
 * and bytes. Buffering adds harness latency, so these runs are diagnostic only.
 * @param {import('@playwright/test').Route} route
 */
export async function forwardFlight(route) {
  const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 });
  try {
    const bytes = await response.body();
    await route.fulfill({ response, body: bytes });
    return bytes;
  } finally { await response.dispose(); }
}

/** Decode the JSON receipt reached by Flight root.a, including outlined values.
 * This is deliberately a JSON-contract subset, not a general React renderer.
 * Unknown tags, dangling/cyclic references and oversized payloads fail closed.
 * Never persist Flight text (it may contain action arguments / credentials).
 */
function actionData(text) {
  const fail = () => { throw new Error('LOCAL_PERF_ACTION_RECEIPT_NOT_FOUND'); };
  text = String(text);
  if (Buffer.byteLength(text) > 2 * 1024 * 1024) fail();
  const chunks = new Map();
  for (const line of text.split('\n')) {
    const match = /^([0-9a-f]+):(.*)$/.exec(line);
    if (!match) continue;
    try { chunks.set(match[1], JSON.parse(match[2])); }
    catch { /* Debug/module/error rows are not JSON model rows. */ }
  }
  let nodes = 0;
  const active = new Set();
  const resolve = (value, depth = 0) => {
    if (++nodes > 100000 || depth > 100) fail();
    if (typeof value === 'string' && value.startsWith('$')) {
      if (value.startsWith('$$')) return value.slice(1);
      const ref = /^\$(@?)([0-9a-f]+)((?::[^:]+)*)$/.exec(value);
      if (!ref || active.has(value) || !chunks.has(ref[2])) return fail();
      active.add(value);
      try {
        let target = chunks.get(ref[2]);
        for (const key of ref[3].split(':').slice(1)) {
          // Paths may traverse another outlined object. Resolve only that
          // intermediate reference; do not expand unrelated root/debug trees.
          if (typeof target === 'string' && target.startsWith('$')) target = resolve(target, depth + 1);
          if (!target || typeof target !== 'object' || !Object.hasOwn(target, key)) fail();
          target = target[key];
        }
        return resolve(target, depth + 1);
      } finally { active.delete(value); }
    }
    if (Array.isArray(value)) return value.map(v => resolve(v, depth + 1));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, depth + 1)]));
    return value;
  };
  const root = chunks.get('0');
  if (!root || !Object.hasOwn(root, 'a')) fail();
  const result = resolve(root.a);
  if (result?.ok !== true) fail();
  return result.data;
}
function validateReceipt(receipt) {
  const fail = () => { throw new Error('LOCAL_PERF_ACTION_RECEIPT_NOT_FOUND'); };
  const strings = value => Array.isArray(value) && value.every(v => typeof v === 'string');
  if (!receipt ||
      !['batchId', 'actorId', 'requestId', 'digest', 'at'].every(k => typeof receipt[k] === 'string') ||
      !receipt.target || typeof receipt.target.type !== 'string' || typeof receipt.target.id !== 'string' ||
      !receipt.counts || typeof receipt.counts !== 'object' ||
      !['createdIds', 'updatedIds', 'warnings', 'appliedHashes'].every(k => strings(receipt[k])) ||
      !Array.isArray(receipt.pending) || !receipt.committed || typeof receipt.committed !== 'object' ||
      (receipt.sources !== undefined && !Array.isArray(receipt.sources))) fail();
  return receipt; // Preserve every field: full deep equality remains mandatory.
}
export const actionReceipt = text => validateReceipt(actionData(text));
export function historyReceipt(text, batchId) {
  const rows = actionData(text);
  if (!Array.isArray(rows)) throw new Error('LOCAL_PERF_ACTION_RECEIPT_NOT_FOUND');
  const matches = rows.filter(row => row?.batchId === batchId);
  if (matches.length !== 1) throw new Error('LOCAL_PERF_ACTION_RECEIPT_NOT_FOUND');
  return validateReceipt(matches[0]);
}
