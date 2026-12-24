'use client';
import { membershipEnabled } from '@/features/management/hooks';
import { usePathname, useParams } from 'next/navigation';
import Link from 'next/link';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { useGroupMembers } from '@/features/groups/hooks/useGroups';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
export default function TripAccessLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (membershipEnabled && pathname.endsWith('/settings')) return children;
  return <LegacyTripAccess>{children}</LegacyTripAccess>;
}
function LegacyTripAccess({ children }: { children: React.ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const trip = useTrip(id);
  const groups = useGroupMembers();
  const { myId, isAdmin } = useCurrentMember();
  if (trip.isPending || (!isAdmin && groups.isPending)) return <p role="status" className="p-8">確認旅程權限中…</p>;
  const allowed = trip.data && (isAdmin || (trip.data.group_id && groups.data?.some(g => g.member_id === myId && g.group_id === trip.data?.group_id)));
  if (trip.isError || groups.isError || !allowed) return <div role="alert" className="p-8 space-y-4">
    <h1 className="text-xl font-bold">無法存取旅程</h1>
    <p>旅程不存在、未獲授權，或連線失敗。</p>
    <button onClick={() => { void trip.refetch(); void groups.refetch(); }}>重試</button>
    <Link href="/">返回首頁</Link>
  </div>;
  return children;
}
