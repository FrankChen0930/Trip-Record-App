'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import type { Session } from '@supabase/supabase-js';

// 提供目前的 Supabase Auth session，並訂閱登入狀態變化。
export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    let changed = false;
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      changed = true;
      if (live) { setSession(s); setLoading(false); }
    });
    void supabase.auth.getSession().then(({ data, error }) => {
      if (live && !changed) { setSession(error ? null : data.session); setLoading(false); }
    }).catch(() => { if (live && !changed) { setSession(null); setLoading(false); } });
    return () => { live = false; data.subscription.unsubscribe(); };
  }, []);

  return { session, loading };
}
