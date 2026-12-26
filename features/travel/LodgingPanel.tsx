'use client';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { useTripMembers } from '@/features/members/hooks/useTripMembers';
import { AvatarStack, Disclosure, Notice } from '@/components/ui';
import { Card } from '@/components/ui/Card';
import { lodgingHints, lodgingShares } from './lodging';
import { BedDouble, TriangleAlert } from 'lucide-react';
import { groupLodgingHints } from './lodging-groups';
import { walletShortDate } from './wallet-time';
import { displayPrice } from './pricing';
import type { Stay, TravelData } from './types';
export function LodgingPanel({ tripId, data }: {
  tripId: string;
  data: TravelData;
}) {
  const trip = useTrip(tripId), members = useTripMembers(tripId);
  if (trip.isError || members.isError)
    return <p role="alert">住宿提醒所需資料載入失敗，請重新整理。</p>;
  if (!trip.data || members.isLoading)
    return <p role="status">載入住宿提醒中…</p>;
  const hints = lodgingHints(trip.data.start_date, trip.data.end_date, data.stays, data.guests, members.data.map(m => m.id));
  const grouped = groupLodgingHints(hints);
  const rows = grouped.map(group => {
    const people = group.memberIds.map(id => ({ id, name: members.data.find(m => m.id === id)?.nickname ?? '同行成員' }));
    const Icon = group.kind === 'change' ? BedDouble : TriangleAlert;
    const dates = group.start === group.end ? walletShortDate(group.start) : `${walletShortDate(group.start)}–${walletShortDate(group.end)}`;
    const message = group.kind === 'gap' ? `缺住宿（${group.nights} 晚）` : group.kind === 'overlap' ? `住宿重疊：${group.names.join('、')}（${group.nights} 晚）` : `換宿：${group.names.join(' → ')}`;
    return <div key={group.key} className="travel-hint-group">
      <Icon aria-hidden="true" size={20} />
      <div>
        <strong>
          {`${dates} ${message}`}
        </strong>
        <div className="travel-hint-people">
          <AvatarStack people={people} size={26} />
          <span>
            {people.map(p => p.name).join('、')}
          </span>
        </div>
      </div>
    </div>;
  });
  return <Card>
    <section aria-label="住宿提醒" className="space-y-2">
      <h2 className="font-bold">住宿提醒</h2>
      {!hints.length && <p>目前沒有住宿空缺、重疊或換宿提醒。</p>}
      {grouped.length > 2 ? <Notice tone="warning" className="travel-hint-notice">
        <Disclosure summary={`${grouped.length} 個住宿提醒`} className="travel-lodging-collapse">
          {rows}
        </Disclosure>
      </Notice> : rows}
      <Disclosure summary={`提醒明細 · ${hints.length} 筆`}>
        <p className="text-sm">入住日包含、退房日不計一晚。提醒供核對；夜車、紅眼航班等例外可保留。</p>
        {hints.map(h => <p key={h.key}>
          {h.date} · {members.data.find(m => m.id === h.memberId)?.nickname ?? '同行成員'} · {h.kind === 'gap' ? '缺住宿' : h.kind === 'overlap' ? `住宿重疊：${h.names.join('、')}` : `換宿提醒：${h.names.join(' → ')}，請安排交通與行李寄放。`}
        </p>)}
      </Disclosure>
    </section>
  </Card>;
}
export function LodgingSplit({ stay, guests, tripId }: {
  stay: Stay;
  guests: TravelData['guests'];
  tripId: string;
}) {
  const { data: members } = useTripMembers(tripId);
  let shares: ReturnType<typeof lodgingShares>;
  try {
    shares = lodgingShares(stay, guests.filter(g => g.stay_id === stay.id).map(g => g.member_id));
  }
  catch {
    return <p role="alert">住宿分房資料需要重新核對</p>;
  }
  return <details className="ui-disclosure" aria-label={`住宿分攤 ${stay.name}`}>
    <summary>{stay.rooms?.length ? '按房分攤' : '全體住宿成員平分'} · {stay.currency ?? ''} {displayPrice(stay.total_price_minor, stay.currency) || '金額未定'}</summary>
    <p className="text-sm">僅供分攤預覽，不自動建立支出。餘數依成員編號分配至最小貨幣單位。</p>
    {stay.rooms?.map((room, i) => <p key={i}>{room.name} {room.room_type} · {displayPrice(room.price_minor, stay.currency)} {stay.currency}</p>)}
    {shares.map(s => <p key={s.memberId}>{members.find(m => m.id === s.memberId)?.nickname ?? '同行成員'} · {displayPrice(s.money.amountMinor, s.money.currency)} {s.money.currency}</p>)}
  </details>;
}
