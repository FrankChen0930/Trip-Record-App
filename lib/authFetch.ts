import { supabase } from '@/lib/supabase/client';
export async function authFetch(url: string, init: RequestInit = {}) {
  if (!url.startsWith('/api/')) throw new Error('INVALID_API_PATH');
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) throw new Error('請先登入');
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${data.session.access_token}`);
  return fetch(url, { ...init, headers });
}
