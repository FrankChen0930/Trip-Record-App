'use client';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/features/auth/hooks/useSession';
import { membershipFlag } from './model';
import { membershipsApi } from '@/features/memberships/api';
export const membershipEnabled = membershipFlag(process.env.NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP);
export function useMembership() {
  const { session, loading } = useSession();
  return useQuery({ queryKey: ['phase1', session?.user.id, 'current'], queryFn: membershipsApi.current, enabled: membershipEnabled && !loading && !!session, retry: false });
}
