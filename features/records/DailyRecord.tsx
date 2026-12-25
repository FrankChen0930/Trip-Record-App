'use client';
import {useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useSessionMutation} from '@/features/auth/useSessionMutation';
import {useMembership} from '@/features/management/hooks';
import {Button,Card} from '@/components/ui';
import {recordsApi} from './api';
import {overlapWarnings,visitSummary,type Activity,type Participation} from './model';
export default function DailyRecord({tripId,day,date,items}:{tripId:string;day:number;date:string;items:Activity[]}){
 const member=useMembership();const client=useQueryClient();const [location,setLocation]=useState('');const [key,setKey]=useState<string|null>(null);const [notice,setNotice]=useState('');const [rating,setRating]=useState('');const [visitDate,setVisitDate]=useState('');const [draftChoices,setDraftChoices]=useState<Record<string,Participation>>({});
 const query=useQuery({queryKey:['records',member.data?.id,tripId],queryFn:async()=>({visits:await recordsApi.visits(tripId),choices:await recordsApi.participation(tripId),state:await recordsApi.state(tripId)}),enabled:!!member.data});
 const mutation=useSessionMutation({mutationFn:async(run:()=>Promise<unknown>)=>run(),onError:async()=>{await client.invalidateQueries({queryKey:['records']});setDraftChoices({});},onSuccess:async()=>{await client.invalidateQueries({queryKey:['records']});await client.invalidateQueries({queryKey:['itinerary','home-footprints']});setDraftChoices({});}});
 function participate(item:string,skipped:boolean,group:string){
  // Capture values before React restores a controlled input or the event target changes.
  setDraftChoices(previous=>({...previous,[item]:{itinerary_id:item,member_id:member.data!.id,subgroup:group,skipped}}));
  mutation.mutate(()=>recordsApi.participate(tripId,item,skipped,group));
 }
 if(query.isPending)return <p role="status">載入實際紀錄…</p>;
 if(query.isError)return <p role="alert">實際紀錄載入失敗。<button onClick={()=>query.refetch()}>重試</button></p>;
 const choices=[...query.data.choices.filter(c=>c.member_id!==member.data?.id||!draftChoices[c.itinerary_id]),...Object.values(draftChoices)];
 const locked=['completed','archived'].includes(query.data.state);const summary=visitSummary(query.data.visits);
 return <Card><section aria-label="實際造訪"><h2>今天一次確認</h2><p>行程預設全員參與。每人確認自己的足跡，不更動原排程；不需 GPS。</p>
 {items.map(item=>{const choice=choices.find(c=>c.itinerary_id===item.id&&c.member_id===member.data?.id);return <div className="flex flex-wrap gap-2 items-center py-2" key={item.id}><span>{item.location}</span><label><input type="checkbox" disabled={locked||mutation.isPending} checked={choice?.skipped??false} onChange={e=>participate(item.id,e.target.checked,choice?.subgroup??'全員')}/>我不去 · {item.location}</label><label>分組 · {item.location}<input className="border rounded p-2 w-28" disabled={locked||mutation.isPending} defaultValue={choice?.subgroup??'全員'} key={choice?.subgroup??'全員'} onBlur={e=>{if(e.target.value!==(choice?.subgroup??'全員'))participate(item.id,choice?.skipped??false,e.target.value);}}/></label></div>;})}
 {overlapWarnings(items,choices,member.data?.id??'').map(w=><p role="status" key={w}>{w}，請確認本人參與安排。</p>)}
 <Button disabled={locked||mutation.isPending||!date} onClick={()=>mutation.mutate(async()=>{const n=await recordsApi.confirm(tripId,day,date);setNotice(`已新增 ${n} 筆造訪；重按不會重複。`);})}>確認本日造訪</Button>
 <form className="flex flex-wrap gap-2 py-3" onSubmit={e=>{e.preventDefault();const stable=key??crypto.randomUUID();setKey(stable);mutation.mutate(async()=>{await recordsApi.save(tripId,stable,visitDate||date,location,rating?Number(rating):null);setRating('');setVisitDate('');setLocation('');setKey(null);setNotice('已加入臨時站。');});}}><label>實際造訪日期<input type="date" required disabled={locked} value={visitDate||date} onChange={e=>setVisitDate(e.target.value)}/></label><label>臨時站名稱<input disabled={locked} required maxLength={200} className="border rounded p-2" value={location} onChange={e=>setLocation(e.target.value)}/></label><label>私人評價<select disabled={locked} value={rating} onChange={e=>setRating(e.target.value)}><option value="">不評分</option>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n} 分</option>)}</select></label><Button type="submit" disabled={locked||mutation.isPending||!date}>手動補登臨時站</Button></form>
 <p>{summary.places} 處地點 · {summary.visits} 次造訪</p>{query.data.visits.map(v=><p key={v.id}>{v.visit_date} · {v.location}<Button variant="secondary" disabled={locked||mutation.isPending} onClick={()=>{setKey(v.id);setVisitDate(v.visit_date);setLocation(v.location);setRating(v.private_rating?String(v.private_rating):'');}}>更正 {v.location}</Button></p>)}
 {notice&&<p role="status">{notice}</p>}{mutation.isError&&<p role="alert">{mutation.error.message}</p>}{locked&&<p>旅程已鎖定；原排程與足跡仍可回顧。</p>}</section></Card>;
}
