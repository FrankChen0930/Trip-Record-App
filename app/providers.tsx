'use client';

import { useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createQueryClient } from '@/lib/query-client';
import { ToastProvider } from '@/components/Toast';
import { ConfirmProvider } from '@/components/ConfirmDialog';
import { TransitionProvider } from '@/features/transitions/TransitionProvider';
import { useSession } from '@/features/auth/hooks/useSession';
import { AuthBridge } from '@/features/auth/AuthBridge';
import { OAuthErrorToast } from '@/features/auth/components/OAuthErrorToast';

// 全站 Provider 組裝層。集中管理 QueryClient 與既有的 Toast / Confirm。
export function Providers({ children }: { children: React.ReactNode }) {
  const { session, loading } = useSession();
  if (loading) return <p role="status" className="p-8">確認登入狀態中…</p>;
  return <AccountProviders key={session?.user.id ?? 'signed-out'}>{children}</AccountProviders>;
}

function AccountProviders({ children }: { children: React.ReactNode }) {
  // 每個帳號使用獨立 QueryClient，舊 mutation callbacks 只能更新已卸載的 client。
  const [queryClient] = useState(() => createQueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ConfirmProvider>
          <TransitionProvider>
            <OAuthErrorToast />
            <AuthBridge>{children}</AuthBridge>
          </TransitionProvider>
        </ConfirmProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
