import { sessionGeneration, assertSessionGeneration, sessionSignal } from '../features/auth/sessionBoundary';
import { supabase } from '@/lib/supabase/client';
export async function authFetch(url: string, init: RequestInit = {}) {
  if (!url.startsWith('/api/')) throw new Error('INVALID_API_PATH');
  const generation = sessionGeneration();
  const { data, error } = await supabase.auth.getSession();
  assertSessionGeneration(generation);
  if (error || !data.session) throw new Error('請先登入');
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${data.session.access_token}`);
  const signal = init.signal ? AbortSignal.any([init.signal, sessionSignal()]) : sessionSignal();
  const response = await fetch(url, { ...init, headers, signal });
  assertSessionGeneration(generation);
  return response;
}
