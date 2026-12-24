'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from './hooks/useSession';
import { authApi } from './api';
import { supabase } from '@/lib/supabase/client';
import { useSessionStore } from '@/stores/session';
import type { Member } from '@/lib/types';
import LoginScreen from './components/LoginScreen';

export function AuthBridge({ children }: { children: React.ReactNode }) {
  const { session, loading } = useSession();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const [result, setResult] = useState<{ user: string; member: Member | null; failed: boolean } | null>(null);
  const [retry, setRetry] = useState(0);
  const userId = session?.user.id;
  const currentMember = useSessionStore(state => state.member);
  useEffect(() => {
    let cancelled = false;
    useSessionStore.getState().setMember(null);
    void queryClient.cancelQueries();
    queryClient.clear();
    void supabase.removeAllChannels();
    if (userId) void (async () => {
      try {
        const claim = await authApi.claimVerifiedEmail();
        // Pre-RLS deployment: missing RPC is allowed ONLY for existing user_id bindings.
        if (claim.error && claim.error.code !== 'PGRST202') throw claim.error;
        const { data, error } = await supabase.from('trip_members')
          .select('id,nickname,real_name,role,user_id,created_at').eq('user_id', userId).limit(2);
        if (error) throw error;
        const member = data?.length === 1 ? data[0] as Member : null;
        if (!cancelled) {
          useSessionStore.getState().setMember(member);
          setResult({ user: userId, member, failed: false });
        }
      } catch {
        if (!cancelled) setResult({ user: userId, member: null, failed: true });
      }
    })();
    return () => { cancelled = true; };
  }, [userId, retry, queryClient]);

  if (pathname === '/login') return children;
  if (loading) return <p role="status" className="p-8">確認登入狀態中…</p>;
  if (!session) return <LoginScreen />;
  if (!result || result.user !== userId) return <p role="status" className="p-8">確認成員資格中…</p>;
  if (!result.member) return <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-8" role="alert">
    <h1 className="text-xl font-bold">{result.failed ? '授權確認失敗' : '尚未獲得授權'}</h1>
    <p>{result.failed ? '請重試，或聯絡管理員。' : '請聯絡管理員，確認預先指定的登入信箱。'}</p>
    <button onClick={() => { setResult(null); setRetry(n => n + 1); }}>重試</button>
    <button onClick={() => void authApi.signOut()}>登出</button>
  </div>;
  if (currentMember?.user_id !== userId || currentMember?.id !== result.member.id)
    return <p role="status" className="p-8">確認成員資格中…</p>;
  return children;
}
