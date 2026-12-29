'use client';

import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { useSession } from '@/features/auth/hooks/useSession';
import { membershipEnabled } from '@/features/management/hooks';
import { matesApi } from './api';
import { installMatesTools, type ModelContext } from './webmcp';

function useSnapshot(tripId: string, account?: string) {
  return useQuery({
    queryKey: ['travel-mates', account, tripId],
    queryFn: () => matesApi.read(tripId),
    enabled: membershipEnabled && !!account,
    retry: false, refetchInterval: 5000, refetchOnWindowFocus: 'always', gcTime: 0,
  });
}
const MatesContext = createContext<ReturnType<typeof useSnapshot> | null>(null);
/** One observer/poll for the whole trip, independent of how many rows are visible. */
export function MatesProvider({ tripId, children }: { tripId: string; children: ReactNode }) {
  const { session } = useSession();
  return <AccountMates key={`${session?.user.id ?? 'signed-out'}:${tripId}`} tripId={tripId} account={session?.user.id}>{children}</AccountMates>;
}
function AccountMates({ tripId, account, children }: { tripId: string; account?: string; children: ReactNode }) {
  const query = useSnapshot(tripId, account);
  const pathname = usePathname();
  const ready = !!account && !!query.data && !query.isError && pathname === `/trip/${tripId}`;
  useEffect(() => {
    if (!ready) return;
    const cleanup = installMatesTools({
      get modelContext() { return (navigator as Navigator & { modelContext?: ModelContext }).modelContext; },
      get toolManager() { return (window as Window & { toolManager?: ModelContext }).toolManager; },
    }, tripId, matesApi, window.location.origin);
    window.addEventListener('pagehide', cleanup);
    return () => { window.removeEventListener('pagehide', cleanup); cleanup(); };
  }, [account, tripId, ready]);
  return <MatesContext.Provider value={query}>{children}</MatesContext.Provider>;
}
export function useMates() { return useContext(MatesContext); }
