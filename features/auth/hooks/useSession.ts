'use client';

import { useEffect, useState, useMemo } from 'react';
import { supabase } from '@/lib/supabase/client';
import { createIdentityBoundary } from '../sessionBoundary';
import type { Session } from '@supabase/supabase-js';

// 提供目前的 Supabase Auth session，並訂閱登入狀態變化。
export function useSession(onIdentityChange?: () => void) {
  const identity = useMemo(() => createIdentityBoundary(() => onIdentityChange?.()), [onIdentityChange]);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    let changed = false;
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      changed = true;
      if (!live) return;
      identity(_event, s?.user.id ?? null);
      if (live) { setSession(s); setLoading(false); }
    });
    void supabase.auth.getSession().then(({ data, error }) => {
      if (live && !changed) {
        const next = error ? null : data.session;
        identity('INITIAL_SESSION', next?.user.id ?? null);
        setSession(next); setLoading(false);
      }
    }).catch(() => { if (live && !changed) { identity('INITIAL_SESSION', null); setSession(null); setLoading(false); } });
    return () => { live = false; data.subscription.unsubscribe(); };
  }, [identity]);

  return { session, loading };
}
