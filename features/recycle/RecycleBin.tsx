'use client';
import { recycleErrorMessage } from './errors';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { useRecycle } from './hooks';
import { RECYCLE_BIN } from '@/lib/featureFlags';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import Modal from '@/components/Modal';
export function RecycleEntry({tripId}:{tripId:string}) {
 return RECYCLE_BIN?<Link className="inline-flex min-h-11 items-center px-3 text-[var(--color-primary)]" href={`/trip/${tripId}/recycle`}>回收桶與版本</Link>:null;
}
export default function RecycleBin({tripId}:{tripId:string}) {
 const trip=useTrip(tripId),{myId}=useCurrentMember();
 const {rows,snapshots,mutation}=useRecycle(tripId,trip.data?.version);
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
 const [snapshot,setSnapshot]=useState<string|null>(null);
 if(!RECYCLE_BIN) return <p className="p-6">回收桶尚未啟用</p>;
 const locked=!trip.data||['completed','archived'].includes(trip.data.manual_lifecycle??trip.data.lifecycle??'');
 const error=mutation.error?.message;
 return <main className="max-w-3xl mx-auto p-4 pb-24 space-y-4 text-[var(--color-ink)]">
  <Link href={`/trip/${tripId}`}>返回旅程</Link><h1 className="text-2xl font-bold">回收桶與版本</h1>
  <p>刪除後 30 天內可復原。復原需符合目前權限；已到期的資料不再提供復原。</p>
  {rows.isPending&&<p role="status">載入回收桶…</p>}
  {rows.isError&&<p role="alert">無法讀取回收桶，請確認目前同行資格與旅程狀態。<Button onClick={()=>rows.refetch()}>重試</Button></p>}
  {error&&<p role="alert">{recycleErrorMessage({message:error})}</p>}
  {rows.data?.length===0&&<p>回收桶目前是空的</p>}
  {rows.data?.map(row=><Card key={row.id} className="space-y-2"><h2 className="font-bold">{row.title}</h2><p>刪除時間：<time dateTime={row.deleted_at}>{new Date(row.deleted_at).toLocaleString('zh-TW')}</time></p><p>復原期限：<time dateTime={row.expires_at}>{new Date(row.expires_at).toLocaleString('zh-TW')}</time></p><Button aria-label={`復原 ${row.title}`} disabled={locked||mutation.isPending||Date.parse(row.expires_at)<=now} onClick={()=>mutation.mutate({kind:row.kind,id:row.id,action:'restore'})}>復原</Button></Card>)}
  <h2 className="text-xl font-bold">正式行程版本</h2><p>復原會建立新方案與版本，保留舊方案、付款、個人票券與足跡。</p>
  {snapshots.isError&&<p role="alert">版本載入失敗<Button onClick={()=>snapshots.refetch()}>重試版本</Button></p>}
  {snapshots.data?.length===0&&<p>尚無正式行程快照；切換方案時會自動保存。</p>}
  {snapshots.data?.map(s=><Card key={s.id} className="space-y-2"><p>版本 {s.version} · {new Date(s.created_at).toLocaleString('zh-TW')}{s.restored_from?' · 復原版本':''}</p><Button aria-label={`復原版本 ${s.version}`} disabled={locked||mutation.isPending||trip.data?.organizer_member_id!==myId} onClick={()=>setSnapshot(s.id)}>復原此版本</Button></Card>)}
  <Modal isOpen={!!snapshot} onClose={()=>setSnapshot(null)} title="確認復原正式行程"><p className="mb-4">目前正式行程會先保存為快照，再建立所選版本的新方案。確定復原？</p>{error&&<p role="alert">復原失敗，請確認權限、引用及版本是否已更新。</p>}<Button disabled={mutation.isPending} onClick={()=>{if(snapshot) mutation.mutate({kind:'snapshot',id:snapshot,action:'restore'},{onSuccess:()=>setSnapshot(null)});}}>確認復原</Button><Button variant="ghost" onClick={()=>setSnapshot(null)}>取消</Button></Modal>
 </main>;
}
