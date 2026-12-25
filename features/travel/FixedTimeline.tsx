'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import { Card } from '@/components/ui/Card';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { useTravel } from './hooks';
import { instant } from './selection';
import { hotelChanges } from './payments';
import type { ItineraryItem } from '@/lib/types';
/** References remain independent of plan snapshots; switching plans cannot copy/move a booking. */
export function FixedTimeline({tripId,date,items}:{tripId:string;date:string;items:ItineraryItem[]}) {
 const {myId}=useCurrentMember();const {data}=useTravel(tripId);
 const refs=useQuery({queryKey:['travel',myId,'fixed',tripId],queryFn:async()=>{
  const {data,error}=await supabase.from('travel_timeline_refs').select('*').eq('trip_id',tripId);
  if(error) throw new Error(error.message);return data as {ref_type:string;ref_id:string}[];
 }});
 const flights=(data?.flights??[]).filter(f=>refs.data?.some(r=>r.ref_type==='flight_segment'&&r.ref_id===f.id)&&f.dep_local.slice(0,10)<=date&&date<=f.arr_local.slice(0,10));
 const stays=(data?.stays??[]).filter(s=>refs.data?.some(r=>r.ref_type==='lodging_stay'&&r.ref_id===s.id)&&s.check_in_local.slice(0,10)<=date&&date<s.check_out_local.slice(0,10));
 const changes=hotelChanges(data?.stays??[],data?.guests??[]).filter(c=>c.date===date);
 return <section aria-label="固定航班與住宿" className="space-y-3 my-3">
  {refs.isError&&<p role="alert">固定行程載入失敗，請重新整理。</p>}
  {flights.map(f=><Card key={f.id}><p className="font-bold">固定航班 · {f.flight_no} {f.dep_airport} → {f.arr_airport}</p><p>{f.dep_local.replace('T',' ')} {f.dep_tz} → {f.arr_local.replace('T',' ')} {f.arr_tz}</p><p>飛行 {(instant(f.arr_local,f.arr_tz)-instant(f.dep_local,f.dep_tz))/60000} 分鐘</p>{items.some(i=>i.start_time&&instant(`${date}T${i.start_time}`,f.dep_tz)<instant(f.arr_local,f.arr_tz)&&(!i.end_time||instant(`${date}T${i.end_time}`,f.dep_tz)>instant(f.dep_local,f.dep_tz)))&&<p role="status">時間可能衝突，請核對同行者與行程時區；固定航班不會自動移動。</p>}<Link className="underline" href={`/trip/${tripId}/wallet`}>查看原訂單</Link></Card>)}
  {stays.map(s=><Card key={s.id}><p className="font-bold">固定住宿 · {s.name}</p><p>{s.check_in_local.slice(0,10)} → {s.check_out_local.slice(0,10)}（退房日不計晚）</p><Link className="underline" href={`/trip/${tripId}/wallet`}>查看原訂房</Link></Card>)}
  {changes.map(c=><p role="status" key={c.key}>換宿提醒：{c.from} → {c.to}，請安排行李寄放與交通。</p>)}
 </section>;
}
