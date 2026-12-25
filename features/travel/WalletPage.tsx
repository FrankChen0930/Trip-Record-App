'use client';
import { LodgingPanel, LodgingSplit } from './LodgingPanel';
import { TransportRoute } from './TransportRoute';
import { LODGING_ALLOCATION, RECYCLE_BIN, DETAILED_TRANSPORT } from '@/lib/featureFlags';
import { recycleRemove } from '@/features/recycle/api';
import { useTravelSave } from './hooks';
import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import BottomTabs from '@/components/BottomTabs';
import Modal from '@/components/Modal';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { useTripMembers } from '@/features/members/hooks/useTripMembers';
import { hotelChanges } from './payments';
import { useTravel } from './hooks';
import { travelEnabled, travelApi } from './api';
import { categories,statusLabels,type RefType } from './types';
import { TravelForm,kindLabels,type Kind,type Booking,modeLabels } from './TravelForm';
import { TravelDetails } from './TravelDetails';
import { segmentHints, localTime, instant } from './selection';
import { durationMinutes, nights } from '@/lib/domain/time';
import { transportModes } from '@/lib/domain/travel';
import { categoryIcons } from './TodayCard';
import './travel.css';
export default function WalletPage(){
 if(!travelEnabled) return <div className="p-6"><p>旅行票夾尚未啟用</p><Link href="/">返回首頁</Link><BottomTabs/></div>;
 return <EnabledWallet/>;
}
function EnabledWallet(){
 const {id:tripId}=useParams<{id:string}>(),{myId}=useCurrentMember();
 const query=useTravel(tripId),{data:members}=useTripMembers(tripId);
 const [date,setDate]=useState(''),[category,setCategory]=useState(''),[member,setMember]=useState(''),[status,setStatus]=useState('');
 const [form,setForm]=useState<{kind:Kind;initial?:Booking;members:string[]}|null>(null);
 const [privateItem,setPrivateItem]=useState<{kind:RefType;id:string;title:string}|null>(null);
 const remove=useTravelSave(async(id:string)=>{const r=await recycleRemove('wallet',id);if(r.error)throw new Error(r.error.message);});
 const data=query.data;
 const open=(kind:Kind,initial?:Booking)=>setForm({kind,initial,members:!initial?[]:kind==='flight'?data!.passengers.filter(p=>p.segment_id===initial.id).map(p=>p.member_id):kind==='stay'?data!.guests.filter(g=>g.stay_id===initial.id).map(g=>g.member_id):kind==='wallet'?data!.holders.filter(h=>h.wallet_item_id===initial.id).map(h=>h.member_id):[]});
 const [memberError,setMemberError]=useState('');
 const edit=async(kind:Kind,row:Booking)=>{if(kind==='transport'){open(kind,row);return;}try{const members=await travelApi.bookingMembers(kind,row.id);setForm({kind,initial:row,members});setMemberError('');}catch{setMemberError('無法編輯此訂單或載入成員，請確認建立者權限');}};
 const actions=(kind:Kind,row:Booking,title:string)=><div className="flex flex-wrap gap-2 mt-2"><Button size="sm" variant="secondary" onClick={()=>void edit(kind,row)}>編輯{kindLabels[kind]}</Button><Button size="sm" variant="ghost" onClick={()=>setPrivateItem({kind:kind==='flight'?'flight_segment':kind==='stay'?'lodging_stay':kind==='transport'?'transport_segment':'wallet_item',id:row.id,title})}>私人資料</Button>{RECYCLE_BIN&&kind==='wallet'&&<Button size="sm" variant="danger" aria-label={`刪除票券 ${title}`} disabled={remove.isPending} onClick={()=>remove.mutate(row.id)}>移至回收桶</Button>}</div>;
 const flights=[...(data?.flights??[])].sort((a,b)=>instant(a.dep_local,a.dep_tz)-instant(b.dep_local,b.dep_tz));
 const tickets=data?.wallet.filter(w=>(!date||w.use_local?.slice(0,10)===date)&&(!category||w.category===category)&&(!member||data.holders.some(h=>h.wallet_item_id===w.id&&h.member_id===member))&&(!status||[w.reservation_status,w.payment_status,w.ticket_status].includes(status as never))).sort((a,b)=>a.use_local&&a.tz&&b.use_local&&b.tz?instant(a.use_local,a.tz)-instant(b.use_local,b.tz):a.use_local?-1:b.use_local?1:a.id.localeCompare(b.id))??[];
 return <main className="travel-page">
   <Link href={`/trip/${tripId}`} className="underline">← 返回旅程</Link><h1 className="text-2xl font-bold mt-4">旅行票夾</h1><p className="text-sm my-2">當地時間 · 私人票碼僅於開啟後顯示</p>
   {remove.isError&&<p role="alert">無法刪除票券，請確認目前權限、付款與引用狀態。</p>}
   {memberError&&<p role="alert">{memberError}</p>}
   <div className="flex flex-wrap gap-2 my-4">{(Object.keys(kindLabels) as Kind[]).map(kind=><Button key={kind} onClick={()=>open(kind)}>新增{kindLabels[kind]}</Button>)}</div>
   {query.isPending?<p role="status">載入旅行資料中…</p>:query.isError?<Card role="alert">旅行資料載入失敗，請確認權限與連線。<Button onClick={()=>query.refetch()}>重試</Button></Card>:<>
   <section aria-label="票夾篩選" className="grid grid-cols-2 gap-3 my-4">
     <label>日期<Input aria-label="篩選日期" type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
     <label>類別<select className="travel-select" aria-label="篩選類別" value={category} onChange={e=>setCategory(e.target.value)}><option value="">全部類別</option>{Object.entries(categories).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
     <label>成員<select className="travel-select" aria-label="篩選成員" value={member} onChange={e=>setMember(e.target.value)}><option value="">可見成員</option>{members.map(m=><option key={m.id} value={m.id}>{m.nickname}{m.id===myId?'（我）':''}</option>)}</select></label>
     <label>狀態<select className="travel-select" aria-label="篩選狀態" value={status} onChange={e=>setStatus(e.target.value)}><option value="">全部狀態</option>{Object.entries(statusLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
   </section>
   <section aria-label="我的票券" data-testid="travel-wallet" className="space-y-3"><h2 className="text-lg font-bold">我的票券</h2>
     {!tickets.length&&<Card>沒有符合條件的票券</Card>}
     {tickets.map(w=><Card key={w.id}><button className="text-left w-full" onClick={()=>setPrivateItem({kind:'wallet_item',id:w.id,title:w.title})}><span>{categoryIcons[w.category]} {categories[w.category]}</span><h3 className="font-bold text-lg">{w.title}</h3><p className="text-sm">{w.use_local?.replace('T',' ').slice(0,16)??'日期未定'} {w.tz}</p><p className="text-sm mt-2">{statusLabels[w.reservation_status]} · {statusLabels[w.payment_status]} · {statusLabels[w.ticket_status]}</p><span className="underline">開啟票券</span></button>{actions('wallet',w,w.title)}</Card>)}
   </section>
   {LODGING_ALLOCATION&&data&&<LodgingPanel tripId={tripId} data={data}/>}
   {!LODGING_ALLOCATION&&hotelChanges(data?.stays??[],data?.guests??[]).map(c=><p role="status" key={c.key}>{c.date} 換宿提醒：{c.from} → {c.to}，請安排交通與行李寄放。</p>)}
   <details className="mt-6" open><summary className="font-bold">航班、住宿與交通</summary><div className="space-y-3 mt-3">
     {flights.map((f,i)=>{const dep=localTime(f.dep_local,f.dep_tz),arr=localTime(f.arr_local,f.arr_tz);const following=flights.slice(i+1).find(next=>next.dep_airport===f.arr_airport&&data?.passengers.some(p=>p.segment_id===f.id&&data.passengers.some(q=>q.segment_id===next.id&&q.member_id===p.member_id)));let hints:string[]=[];let minutes:number|null=null;try{hints=segmentHints(dep,arr,following?localTime(following.dep_local,following.dep_tz):undefined);minutes=durationMinutes(dep,arr);}catch{hints=['時間資料需核對'];}return <Card key={f.id}><h3 className="font-bold">✈️ {f.flight_no} {f.dep_airport} → {f.arr_airport}</h3><p>{f.dep_local.replace('T',' ').slice(0,16)} {f.dep_tz}</p><p>→ {f.arr_local.replace('T',' ').slice(0,16)} {f.arr_tz}</p><p>{minutes===null?'飛行時間待核對':`飛行 ${minutes} 分鐘`}</p>{hints.map(h=><p className="text-sm" key={h}>{h}</p>)}{actions('flight',f,f.flight_no??'航班')}</Card>;})}
     {data?.stays.map(s=><Card key={s.id}><h3 className="font-bold">🏨 {s.name}</h3><p>{s.address}</p><p>{s.check_in_local.replace('T',' ').slice(0,16)} → {s.check_out_local.replace('T',' ').slice(0,16)} {s.tz}</p><p>{nights(s.check_in_local.slice(0,10),s.check_out_local.slice(0,10))} 晚 · {s.breakfast?'含早餐':'早餐未包含'}</p>{LODGING_ALLOCATION&&<LodgingSplit stay={s} guests={data.guests} tripId={tripId}/>} {actions('stay',s,s.name)}</Card>)}
     {data?.transports.map(t=><Card key={t.id}><h3 className="font-bold">{modeLabels[transportModes.indexOf(t.mode)]??'未知'} {t.from_station} → {t.to_station}</h3><p>{t.dep_local?.replace('T',' ').slice(0,16)??'時間未定'} {t.dep_tz}</p><p>{t.detailed?'各路段時間來源見明細':t.status==='verified'?`已查證 ${t.verified_on}`:t.status==='timetable'?'時刻表':'估計'}</p>{DETAILED_TRANSPORT&&<TransportRoute transport={t}/>} {actions('transport',t,t.route_no??'交通')}</Card>)}
   </div></details>
   {!!data?.preparation.length&&<section className="mt-6 space-y-2"><h2 className="font-bold">同行準備狀態</h2>{data.preparation.map((p,i)=><Card key={i}>{members.find(m=>m.id===p.member_id)?.nickname??'同行成員'} · {categories[p.category]}<p>{statusLabels[p.reservation_status]} · {statusLabels[p.payment_status]} · {statusLabels[p.ticket_status]}</p></Card>)}</section>}
   </>}
   {form&&<Modal isOpen onClose={()=>setForm(null)} title={`${form.initial?'編輯':'新增'}${kindLabels[form.kind]}`}><TravelForm key={`${form.kind}-${form.initial?.id??'new'}`} kind={form.kind} tripId={tripId} initial={form.initial} memberIds={form.members} onSaved={()=>setForm(null)} onClose={()=>setForm(null)}/></Modal>}
   {privateItem&&<TravelDetails {...privateItem} tripId={tripId} onClose={()=>setPrivateItem(null)}/>}
   <BottomTabs/>
 </main>;
}
