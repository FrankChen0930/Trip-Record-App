'use client';
import {DESTINATIONS} from '@/lib/featureFlags';
import {useDestinations} from '@/features/destinations/hooks';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import type { Trip, ItineraryItem } from '@/lib/types';
import { todayWallet, tonightStays, localDate, instant, safeTravelUrl, nextItinerary } from './selection';
import { useTravel } from './hooks';
import { isTimeZone } from '@/lib/domain/time';
import { categories, type Wallet } from './types';
import { TravelDetails } from './TravelDetails';
import './travel.css';
export const categoryIcons={flight:'✈️',lodging:'🏨',transport:'🚆',ticket:'🎟️',experience:'✨',restaurant:'🍴',rental:'🚗',internet:'📶',insurance:'🛡️',other:'📎'};
export function TodayCard({trip,items,home=false}:{trip:Trip;items:ItineraryItem[];home?:boolean}) {
 const destination=useDestinations(trip.id);
 const query=useTravel(trip.id),{myId}=useCurrentMember();
 const [opened,setOpened]=useState<Wallet|null>(null);
 const [now,setNow]=useState(()=>new Date());
 useEffect(()=>{const timer=setInterval(()=>setNow(new Date()),60_000);return ()=>clearInterval(timer);},[]);
 const data=query.data;
 const sortedFlights=[...(data?.flights??[])].sort((a,b)=>instant(a.dep_local,a.dep_tz)-instant(b.dep_local,b.dep_tz));
 const deviceTz=Intl.DateTimeFormat().resolvedOptions().timeZone;
 const declaredStart='start_timezone' in trip?String(trip.start_timezone):'';
 const declaredEnd='end_timezone' in trip?String(trip.end_timezone):'';
 const startZone=isTimeZone(declaredStart)?declaredStart:sortedFlights[0]?.dep_tz??deviceTz;
 const endZone=isTimeZone(declaredEnd)?declaredEnd:sortedFlights.at(-1)?.arr_tz??deviceTz;
 const manual='manual_lifecycle' in trip?trip.manual_lifecycle:null;
 const lifecycle=manual??('lifecycle' in trip?trip.lifecycle:null);
 const locked=lifecycle==='completed'||lifecycle==='archived';
 const ongoing=!locked && localDate(now,startZone)>=trip.start_date && localDate(now,endZone)<=(trip.end_date??trip.start_date);
 const tickets=data?todayWallet(data.wallet,data.holders,myId??'',now):[];
 if(!ongoing && (!home||!tickets.length)) return home?null:<Link className="block p-4 underline" href={`/trip/${trip.id}/wallet`}>旅行票夾</Link>;
 const stays=data?tonightStays(data.stays,now).filter(s=>data.guests.some(g=>g.stay_id===s.id&&g.member_id===myId)):[];
 const localSegment=DESTINATIONS?destination.query.data?.segments.findLast(s=>{const date=localDate(now,s.timezone);return s.start_date<=date&&date<=s.end_date;}):undefined;
 const zone=localSegment?.timezone??(home?tickets[0]?.tz:null)??stays[0]?.tz??sortedFlights.filter(f=>instant(f.arr_local,f.arr_tz)<=now.getTime()).at(-1)?.arr_tz??startZone;
 const date=localDate(now,zone);
 const segments=[...(data?.flights??[]).filter(f=>data?.passengers.some(p=>p.segment_id===f.id&&p.member_id===myId)).map(f=>({id:f.id,label:`${f.flight_no??'航班'} ${f.dep_airport??''} → ${f.arr_airport??''}`,dep:f.dep_local,arr:f.arr_local,depTz:f.dep_tz,arrTz:f.arr_tz})),...(data?.transports??[]).filter(t=>t.dep_local&&t.dep_tz).map(t=>({id:t.id,label:`${t.from_station??''} → ${t.to_station??''}`,dep:t.dep_local!,arr:t.arr_local,depTz:t.dep_tz!,arrTz:t.arr_tz}))].filter(s=>instant(s.dep,s.depTz)>=now.getTime()).sort((a,b)=>instant(a.dep,a.depTz)-instant(b.dep,b.depTz));
 const next=nextItinerary(items,trip.start_date,zone,now,DESTINATIONS&&(destination.query.data?.day_zero??false));
 return <Card data-testid="travel-today" className="m-4 space-y-3" style={{maxWidth:760,marginInline:'auto'}}>
   <div className="flex justify-between items-center"><h2 className="text-xl font-bold">{home?`${trip.name} · 今天`:'今天'}</h2><Link className="underline" href={`/trip/${trip.id}/wallet`}>旅行票夾 →</Link></div>
   <p className="text-sm">{date} · {zone}</p>
   {query.isPending?<p role="status">載入旅行資料中…</p>:query.isError?<p role="alert">旅行資料載入失敗 <Button onClick={()=>query.refetch()}>重試</Button></p>:<>
   {!home&&<div><h3 className="font-bold">下一個行程</h3><p>{next?`${next.start_time?.slice(0,5)??'時間未定'} ${next.location}`:'今天沒有待開始的行程'}</p><p className="text-xs">行程時區依住宿／航段推定，請核對。</p></div>}
   <div><h3 className="font-bold">今天的票券</h3>{tickets.length?tickets.map(w=><button key={w.id} className="block w-full text-left py-3 border-b border-[var(--color-border-hairline)]" onClick={()=>setOpened(w)}>{categoryIcons[w.category]} {w.use_local?.slice(11,16)} {w.title} <span className="text-sm">開啟</span></button>):<p>今天沒有可使用的票券</p>}</div>
   <div><h3 className="font-bold">今晚住宿</h3>{stays.length?stays.map(s=><div key={s.id}><p>{s.name}</p><p className="text-sm">{s.address}</p>{safeTravelUrl(s.map_url)&&<a className="underline" href={safeTravelUrl(s.map_url)!} target="_blank" rel="noreferrer">開啟住宿地圖</a>}</div>):<p>尚無住宿安排，夜車或紅眼班機可略過</p>}</div>
   <div><h3 className="font-bold">下一段交通</h3>{segments[0]?<><p>{segments[0].label}</p><p className="text-sm">{segments[0].dep.replace('T',' ').slice(0,16)} {segments[0].depTz!==deviceTz?segments[0].depTz:''} → {segments[0].arr?.replace('T',' ').slice(0,16)??'時間未定'} {segments[0].arrTz!==deviceTz?segments[0].arrTz:''}</p></>:<p>尚無後續航班或交通</p>}</div>
   </>}
   {opened&&<TravelDetails kind="wallet_item" id={opened.id} tripId={trip.id} title={`${categories[opened.category]} · ${opened.title}`} onClose={()=>setOpened(null)}/>}
 </Card>;
}
