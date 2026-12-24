'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { membershipsApi } from '@/features/memberships/api';
import { membershipEnabled, useMembership } from './hooks';
import { canManage } from './model';
export function ManagementEntry() {
  const membership = useMembership();
  if (!membershipEnabled) return null;
  if (membership.isError) return <p role="alert">管理權限確認失敗，請重新整理。</p>;
  return canManage(membership.data) ? <Link className="mgmt-link" href="/manage">管理中心</Link> : null;
}
export function TripSettingsEntry({ tripId }: { tripId: string }) {
  const role = useQuery({ queryKey: ['phase1', 'trip-role', tripId], queryFn: () => membershipsApi.tripRole(tripId), enabled: membershipEnabled, retry: false });
  if (!membershipEnabled || role.data !== 'organizer') return null;
  return <Link className="mgmt-link" href={`/trip/${tripId}/settings`}>旅程設定</Link>;
}
