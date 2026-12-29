'use client';
import { MatesProvider } from '@/features/travel-mates/MatesProvider';
import { useQuery } from '@tanstack/react-query';
import { membershipsApi } from '@/features/memberships/api';
import { Card, Button } from '@/components/ui';
import { membershipEnabled, useMembership } from '@/features/management/hooks';
import { usePathname, useParams } from 'next/navigation';
import Link from 'next/link';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { useGroupMembers } from '@/features/groups/hooks/useGroups';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
export default function TripAccessLayout({ children }: { children: React.ReactNode; }) {
  const pathname = usePathname();
  if (membershipEnabled && pathname.endsWith('/settings')) return children;
  if (membershipEnabled) return <Phase1TripAccess>{children}</Phase1TripAccess>;
  return <LegacyTripAccess>{children}</LegacyTripAccess>;
}
function LegacyTripAccess({ children }: { children: React.ReactNode; }) {
  const { id } = useParams<{ id: string; }>();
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
  return <MatesProvider tripId={id}>{children}</MatesProvider>;
}
function Phase1TripAccess({ children }: { children: React.ReactNode; }) {
  const { id } = useParams<{ id: string; }>();
  const membership = useMembership();
  const role = useQuery({
    queryKey: ['phase1', membership.data?.id, 'access', id],
    queryFn: () => membershipsApi.tripAccess(id), enabled: membership.data?.status === 'active', retry: false
  });
  if (membership.isError || role.isError) return <AccessFailure retry={() => { void membership.refetch(); void role.refetch(); }} />;
  if (membership.isPending || (membership.data?.status === 'active' && role.isPending)) return <p role="status" className="p-8">確認旅程權限中…</p>;
  if (role.data?.role === 'organizer' || role.data?.role === 'participant' || role.data?.legacyEditor) return <MatesProvider tripId={id}>{children}</MatesProvider>;
  if (role.data?.role === 'spectator') return <SharedTrip tripId={id} />;
  return <AccessFailure retry={() => { void role.refetch(); }} />;
}
function AccessFailure({ retry }: { retry: () => void; }) {
  return <div role="alert" className="p-8 space-y-4">
    <h1 className="text-xl font-bold">無法存取旅程</h1>
    <p>旅程不存在、未獲授權，或連線失敗。</p>
    <Button onClick={retry}>重試</Button>
    <Link href="/">返回首頁</Link>
  </div>;
}
function SharedTrip({ tripId }: { tripId: string; }) {
  const query = useQuery({
    queryKey: ['phase1', 'shared-trip', tripId], retry: false, queryFn: async () => {
      const [summaries, content] = await Promise.all([membershipsApi.summaries(), membershipsApi.sharedContent(tripId)]);
      const summary = summaries.find(s => s.id === tripId);
      if (!summary) throw new Error('TRIP_FORBIDDEN');
      return { summary, content };
    }
  });
  if (query.isPending) return <p role="status" className="p-8">載入分享內容中…</p>;
  if (query.isError) return <AccessFailure retry={() => { void query.refetch(); }} />;
  const { summary, content } = query.data;
  return <section className="p-6 space-y-4">
    <h1 className="text-2xl font-bold">{summary.name}</h1>
    <p>{summary.start_date} ～ {summary.end_date}</p>
    <p>群組分享・僅供瀏覽</p>
    {content && <>
      <Card>
        <h2>分享行程</h2>
        {content.itinerary.map(i => <p key={i.id}>Day {i.day} {i.startTime} {i.location}</p>)}
      </Card>
      <Card>
        <h2>分享景點與地圖座標</h2>
        {content.places.map(p => <p key={p.id}>{p.title}{p.lat != null && p.lng != null ? `（${p.lat}, ${p.lng}）` : ''}</p>)}
      </Card>
      <Card>
        <h2>分享相簿</h2>
        <p>共 {content.album.length} 張分享照片；受控照片連結尚待媒體整合。</p>
      </Card>
    </>}
    <Link href="/">返回首頁</Link>
  </section>;
}
