'use client';
import Link from 'next/link';
import { useMates } from '@/features/travel-mates/MatesProvider';
import { fixedTimelineRows } from './fixed-timeline';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import { Plane, BedDouble, LockKeyhole } from 'lucide-react';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { useTravel } from './hooks';
import { instant } from './selection';
import { hotelChanges } from './payments';
import { Bubble } from '@/components/ui';
import { travelTimeLabel } from './time-label';
import type { ItineraryItem } from '@/lib/types';
/** References remain independent of plan snapshots; switching plans cannot copy/move a booking. */
export function FixedTimeline({ tripId, date, items, slot }: { tripId: string; date: string; items: ItineraryItem[]; slot?: { from: string; to: string; first: boolean; last: boolean; }; }) {
  const mates=useMates();
  const { myId } = useCurrentMember();
  const { data } = useTravel(tripId);
  const refs = useQuery({
    queryKey: ['travel', myId, 'fixed', tripId],
    queryFn: async () => {
      const { data, error } = await supabase.from('travel_timeline_refs').select('*').eq('trip_id', tripId);
      if (error) throw new Error(error.message);
      return data as { ref_type: string; ref_id: string }[];
    },
  });
  const { flights, stays } = fixedTimelineRows({
    tripId, date, slot, flights: data?.flights ?? [], stays: data?.stays ?? [], refs: refs.data ?? [],
    shared: mates?.data?.items ?? [], participants: mates?.data?.participants ?? [],
  });
  const changes = hotelChanges(data?.stays ?? [], data?.guests ?? []).filter(c => c.date === date);
  return (
    <section aria-label="固定航班與住宿" className="detail-fixed-timeline">
      {refs.isError && (!slot || slot.first) && <p role="alert">固定行程載入失敗，請重新整理。</p>}
      {flights.map(f => (
        <article className="detail-fixed-stop" key={f.id}>
          <div className="detail-time">{f.dep_local.slice(11, 16)}<small>至 {f.arr_local.slice(11, 16)}</small></div>
          <div className="detail-node"><b><Plane size={14} aria-hidden="true" /></b></div>
          <div className="ui-ticket detail-fixed-row">
            <div className="detail-fixed-title">
              <Bubble tint="a"><Plane /></Bubble>
              <div><span className="detail-fixed-badge"><LockKeyhole size={13} aria-hidden="true" />固定</span><p className="detail-fixed-route" title={`${f.flight_no} ${f.dep_airport} → ${f.arr_airport}`}>{f.title}</p></div>
            </div>
            <p className="ui-num detail-fixed-time" title={`${f.dep_local} ${f.dep_tz} → ${f.arr_local} ${f.arr_tz}`}>{travelTimeLabel(f.dep_local, f.dep_tz, f.arr_local, f.arr_tz, { departure: f.dep_airport, arrival: f.arr_airport })}</p>
            <p className="detail-fixed-assignment">{f.assignment}</p>
            <div className="detail-fixed-footer"><span>{f.dep_tz && f.arr_tz ? `飛行 ${(instant(f.arr_local, f.arr_tz) - instant(f.dep_local, f.dep_tz)) / 60000} 分鐘` : '時間未定'}</span><Link className="ui-btn ui-btn-soft" aria-label="查看原訂單 · 開啟票夾" href={f.href}>開啟票夾</Link></div>
            {f.dep_tz && f.arr_tz && items.some(i => i.start_time && instant(`${date}T${i.start_time}`, f.dep_tz) < instant(f.arr_local, f.arr_tz) && (!i.end_time || instant(`${date}T${i.end_time}`, f.dep_tz) > instant(f.dep_local, f.dep_tz))) && <p role="status" className="detail-fixed-warning">時間可能衝突，請核對同行者與行程時區；固定航班不會自動移動。</p>}
          </div>
        </article>
      ))}
      {(!slot || slot.last) && stays.map(stay => (
        <article className="detail-fixed-stop" key={stay.id}>
          <div className="detail-time">{stay.check_in_local.slice(11, 16) || '時間未定'}</div>
          <div className="detail-node"><b><BedDouble size={14} aria-hidden="true" /></b></div>
          <div className="ui-ticket detail-fixed-row">
            <div className="detail-fixed-title"><Bubble tint="d"><BedDouble /></Bubble><div><span className="detail-fixed-badge"><LockKeyhole size={13} aria-hidden="true" />固定</span><p className="detail-fixed-route">{stay.title}</p></div></div>
            <p className="detail-fixed-time ui-num" title={`${stay.check_in_local} ${stay.tz} → ${stay.check_out_local} ${stay.tz}`}>{travelTimeLabel(stay.check_in_local, stay.tz, stay.check_out_local, stay.tz)}</p>
            <p className="detail-fixed-assignment">{stay.assignment}</p>
            <div className="detail-fixed-footer"><span>退房日不計晚</span><Link className="ui-btn ui-btn-soft" aria-label="查看原訂房 · 查看" href={stay.href}>查看</Link></div>
          </div>
        </article>
      ))}
      {(!slot || slot.last) && changes.map(change => <p role="status" key={change.key}>換宿提醒：{change.from} → {change.to}，請安排行李寄放與交通。</p>)}
    </section>
  );
}
