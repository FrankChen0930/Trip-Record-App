import { captureSessionOperation, SessionChangedError, onSessionReset, type SessionOperation } from '../features/auth/sessionBoundary';
import { supabase } from '@/lib/supabase/client';

let refreshing: { userId: string; generation: number; failedToken: string; promise: Promise<string | null> } | undefined;
onSessionReset(() => { refreshing = undefined; });

async function sessionToken(operation: SessionOperation, expectedUser: string) {
  const { data, error } = await operation.run(() => supabase.auth.getSession());
  if (error || !data.session) throw new SessionChangedError();
  if (data.session.user.id !== expectedUser) throw new SessionChangedError();
  return data.session.access_token;
}

async function newerToken(operation: SessionOperation, userId: string, failedToken: string) {
  const current = await sessionToken(operation, userId);
  if (current !== failedToken) return current;
  operation.assert();
  let flight = refreshing;
  if (!flight || flight.userId !== userId || flight.generation !== operation.generation || flight.failedToken !== failedToken) {
    const promise = (async () => {
      const { error } = await operation.run(() => supabase.auth.refreshSession());
      if (error) return null;
      // Read back SDK state rather than trusting a delayed refresh response.
      return sessionToken(operation, userId);
    })();
    flight = { userId, generation: operation.generation, failedToken, promise };
    refreshing = flight;
    // Retain this result for this failed token: a concurrent lookup/401 may arrive
    // after refresh settled. A new failed token or session reset replaces it.
    void promise.catch(() => {});
  }
  const token = await operation.run(() => flight.promise);
  return token !== failedToken ? token : null;
}

export async function authFetch(url: string, init: RequestInit = {}, operation = captureSessionOperation()) {
  if (!url.startsWith('/api/')) throw new Error('INVALID_API_PATH');
  const { data, error } = await operation.run(() => supabase.auth.getSession());
  if (error || !data.session) throw new Error('請先登入');
  const userId = data.session.user.id;
  if (userId !== operation.userId) throw new SessionChangedError();
  const token = data.session.access_token;
  const signal = init.signal ? AbortSignal.any([init.signal, operation.signal]) : operation.signal;
  const send = (accessToken: string) => operation.run(() => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${accessToken}`);
    return fetch(url, { ...init, headers, signal });
  });
  const response = await send(token);
  if (response.status !== 401) return response;
  const fresh = await newerToken(operation, userId, token);
  operation.assert();
  if (!fresh) return response;
  // One retry only. 403, other statuses and a terminal second 401 are returned unchanged.
  return send(fresh);
}
