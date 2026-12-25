// A hard navigation cancels ordinary requests, so the last memo autosave could be lost.
// keepalive lets that one small write outlive the page. Browsers cap keepalive bodies at 64 KiB.
const LIMIT = 60_000;
export function withMemoKeepalive(input: RequestInfo | URL, init: RequestInit = {}): RequestInit {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (init.method !== 'PATCH' || !url.includes('/rest/v1/trip_memos') || typeof init.body !== 'string') return init;
  return new TextEncoder().encode(init.body).length <= LIMIT ? { ...init, keepalive: true } : init;
}
