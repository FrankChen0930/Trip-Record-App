'use client';

import { useCallback, useEffect, useState, Fragment } from 'react';
import { usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from './hooks/useSession';
import { authApi } from './api';
import { supabase } from '@/lib/supabase/client';
import { useSessionStore } from '@/stores/session';
import type { Member } from '@/lib/types';
import { authorizationFailure } from './authorizationFailure';
import { resetSessionState, sessionGeneration } from './sessionBoundary';
import { clearMemoAutosaveQueues } from '@/features/memo/autosaveState';
import LoginScreen from './components/LoginScreen';
import { membershipEnabled } from '@/features/management/hooks';
import { membershipsApi } from '@/features/memberships/api';
import { bridgeGate } from './bridgeGate';

export function AuthBridge({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const reset = useCallback(() => {
    let storage: Storage | undefined;
    try { storage = window.localStorage; } catch { /* Storage can be disabled. */ }
    resetSessionState(storage);
    clearMemoAutosaveQueues(queryClient);
    useSessionStore.getState().setMember(null);
    void queryClient.cancelQueries();
    queryClient.clear();
    void supabase.removeAllChannels();
  }, [queryClient]);
  const { session, loading } = useSession(reset);
  const [result, setResult] = useState<{ user: string; member: Member | null; failure: 'maintenance' | 'failed' | null } | null>(null);
  const [retry, setRetry] = useState(0);
  const userId = session?.user.id;
  const currentMember = useSessionStore(state => state.member);
  useEffect(() => {
    let cancelled = false;
    const generation = sessionGeneration();
    const stale = () => cancelled || generation !== sessionGeneration();
    useSessionStore.getState().setMember(null);
    void queryClient.cancelQueries();
    queryClient.clear();
    void supabase.removeAllChannels();
    if (userId) void (async () => {
      try {
        if (membershipEnabled) {
          // Phase 1 disables automatic email claims; invitations grant membership explicitly.
          const membership = await membershipsApi.current();
          if (stale()) return;
          if (membership?.status !== 'active') {
            if (!stale()) setResult({ user: userId, member: null, failure: null });
            return;
          }
        } else {
          const claim = await authApi.claimVerifiedEmail();
          if (stale()) return;
          // Pre-RLS deployment: missing RPC is allowed ONLY for existing user_id bindings.
          if (claim.error && claim.error.code !== 'PGRST202') throw { ...claim.error, status: claim.status };
        }
        if (stale()) return;
        const { data, error, status } = await supabase.from('trip_members')
          .select('id,nickname,real_name,role,user_id,created_at').eq('user_id', userId).limit(2);
        if (error) throw { ...error, status };
        const member = data?.length === 1 ? data[0] as Member : null;
        if (!stale()) {
          useSessionStore.getState().setMember(member);
          setResult({ user: userId, member, failure: null });
        }
      } catch (error) {
        if (!stale()) setResult({ user: userId, member: null, failure: authorizationFailure(error) });
      }
    })();
    return () => { cancelled = true; };
  }, [userId, retry, queryClient]);

  // Wait for this bridge's initial identity reset before mounting any consent fetch.
  // A later account change must still cancel all work from the previous identity.
  // The OAuth consent page performs its own login and server-verified membership checks.
  // Preserve its PKCE/state query through the existing Supabase Google flow.
  const gate = bridgeGate({ pathname, loading });
  if (gate === 'children') return children;
  if (gate === 'loading') return <p role="status" className="p-8">確認登入狀態中…</p>;
  const invitation = membershipEnabled && pathname.startsWith('/invite/');
  if (invitation && !session) return children;
  if (!session) return <LoginScreen />;
  if (!result || result.user !== userId) return <p role="status" className="p-8">確認成員資格中…</p>;
  // Mount public invitation queries only after the account-change cache reset above.
  // Otherwise clear() can remove an observed preview and leave it pending forever.
  if (invitation) return <Fragment key={userId}>{children}</Fragment>;
  if (!result.member) return <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-8" role="alert">
    <h1 className="text-xl font-bold">{result.failure === 'maintenance' ? '服務維護中，請稍後再試' : result.failure ? '授權確認失敗' : '尚未獲得授權'}</h1>
    <p>{result.failure === 'maintenance' ? '服務恢復後，請按重試或重新整理。' : result.failure ? '請重試，或聯絡管理員。' : '請聯絡管理員，確認預先指定的登入信箱。'}</p>
    <button onClick={() => { setResult(null); setRetry(n => n + 1); }}>重試</button>
    <button onClick={() => void authApi.signOut()}>登出</button>
  </div>;
  if (currentMember?.user_id !== userId || currentMember?.id !== result.member.id)
    return <p role="status" className="p-8">確認成員資格中…</p>;
  return <Fragment key={userId}>{children}</Fragment>;
}
