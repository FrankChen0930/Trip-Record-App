'use client';
import {useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useSessionMutation} from '@/features/auth/useSessionMutation';
import {Button,Card} from '@/components/ui';
import {tripsApi} from '@/features/trips/api';
import {recordsApi} from './api';
import {stateLabels} from './model';
export default function LifecycleControls({tripId}:{tripId:string}){
 const client=useQueryClient();const [reason,setReason]=useState('');const [startZone,setStartZone]=useState('');const [endZone,setEndZone]=useState('');
 const query=useQuery({queryKey:['records','lifecycle',tripId],queryFn:async()=>{const state=await recordsApi.state(tripId);const {data,error}=await tripsApi.get(tripId);if(error)throw error;return {startZone:data.start_timezone as string??'Asia/Taipei',endZone:data.end_timezone as string??'Asia/Taipei',version:data.version as number,state};}});
 const mutation=useSessionMutation({mutationFn:async(action:string)=>{if(action==='timezones')await recordsApi.timezones(tripId,query.data!.version,startZone||query.data!.startZone,endZone||query.data!.endZone,reason);else await recordsApi.transition(tripId,action,query.data!.version,reason);},onSuccess:async()=>{setReason('');await client.invalidateQueries();}});
 return <Card><section aria-label="旅程狀態"><h2>旅程狀態</h2>{query.isPending?<p>載入狀態…</p>:query.isError?<p role="alert">無法讀取狀態</p>:<><p>{stateLabels[query.data.state]}</p><p>完成前請確認未結帳、未確認造訪與未完成上傳。完成後鎖住帳務與行程，仍可補照片；封存後共用內容唯讀。</p><label>狀態變更原因<input className="border rounded p-2 w-full" required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label><details><summary>起訖時區</summary><label>起點 IANA 時區<input className="border rounded p-2" placeholder={query.data.startZone} value={startZone} onChange={e=>setStartZone(e.target.value)}/></label><label>終點 IANA 時區<input className="border rounded p-2" placeholder={query.data.endZone} value={endZone} onChange={e=>setEndZone(e.target.value)}/></label><Button disabled={!reason.trim()||mutation.isPending||['completed','archived'].includes(query.data.state)} onClick={()=>mutation.mutate('timezones')}>儲存時區</Button></details><div className="flex flex-wrap gap-2 mt-3">{(['planning','ongoing','wrap_up'].includes(query.data.state)?[['complete','完成旅程']]:query.data.state==='completed'?[['archive','封存旅程'],['reopen','重開至整理中']]:[['reopen','重開至整理中']]).map(([action,label])=><Button key={action} disabled={!reason.trim()||mutation.isPending} onClick={()=>mutation.mutate(action)}>{label}</Button>)}</div></>}{mutation.isError&&<p role="alert">{mutation.error.message}</p>}</section></Card>;
}
