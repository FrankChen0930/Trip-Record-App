'use client';
import { useDraggable, useDndMonitor, useDroppable } from '@dnd-kit/core';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSessionMutation } from '@/features/auth/useSessionMutation';
import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card } from '@/components/ui/Card';
import CandidateSources from '@/features/import/CandidateSources';
import Modal from '@/components/Modal';
import type { Trip, BucketItem } from '@/lib/types';
import {useDestinations} from '@/features/destinations/hooks';
import {currencyExponents,type Currency} from '@/lib/domain/money';
import { DESTINATIONS, RECYCLE_BIN } from '@/lib/featureFlags';
import { recycleErrorMessage } from '@/features/recycle/errors';
import { recycleApi } from '@/features/recycle/api';
import { pretripApi } from './pretripApi';
import { candidateCategories, intentions, preferences, voteTally, placementCount, planComparison } from './pretrip';
const emptyCandidate = {title:'',category:'spot',price:'',address:'',lat:'',lng:'',sourceUrl:'',privateNote:'',privateSourceUrl:'',intent:'discuss'};
const field = 'w-full rounded-xl p-2 bg-[var(--color-bg-page)] border border-[var(--color-border)]';
function CandidateDragHandle({item,disabled}:{item:BucketItem;disabled:boolean}) {
 const {setNodeRef,attributes,listeners}=useDraggable({id:`pretrip-${item.id}`,data:{type:'PretripCandidate',item},disabled});
 return <button ref={setNodeRef} {...attributes} {...listeners} disabled={disabled} aria-label={`拖曳安排 ${item.title}`} className="min-h-11 px-2 cursor-grab text-[var(--color-primary)]">拖曳至正式行程時間格</button>;
}
export default function PretripPanel({ trip, disabled = false }: {trip: Trip; disabled?: boolean}) {
 const destination=useDestinations(trip.id);
 const [estimateCurrency,setEstimateCurrency]=useState<Currency>('TWD');
 const { myId } = useCurrentMember();
 const client = useQueryClient();
 const {setNodeRef: setPoolNodeRef} = useDroppable({id:"bucket-pool"});
 const query = useQuery({queryKey:['pretrip',trip.id],queryFn:()=>pretripApi.list(trip.id),refetchOnWindowFocus:true,refetchInterval:20000});
 const [selected,setSelected] = useState<string | null>(null), [compare,setCompare] = useState(false), [add,setAdd] = useState(false);
 const [showPlaced,setShowPlaced] = useState(false),[listId,setListId] = useState(''),[listName,setListName] = useState('');
 const [error,setError] = useState(''),[name,setName] = useState(''),[day,setDay] = useState(1);
 const [form,setForm] = useState(emptyCandidate);
 const data=query.data, planId=selected??trip.active_plan_id??null;
 const mutation = useSessionMutation({mutationFn:async({action,payload}:{action:string;payload:Record<string,unknown>})=>{
  if (disabled) throw new Error('規劃資料尚未就緒');
  const operation=captureSessionOperation();
  if(action==='recycle_candidate') { const r=await operation.run(()=>recycleApi.write('candidate',String(payload.id),'delete',trip.version??0));if(r.error) throw new Error(r.error.message);return r.data as {id:string;version:number}; }
  return operation.run(()=>pretripApi.write(trip.id,action,payload,trip.version??0));
 },onSuccess:async()=>{
  setError('');
  await Promise.all(['pretrip','trip','plan','itinerary'].map(key=>client.invalidateQueries({queryKey:[key,trip.id]})));
 },onError:(e: Error)=>{setError(e.message.includes('RECYCLE_')?recycleErrorMessage(e):e.message.includes('CONFLICT')?'資料已更新，請重新整理後再試。':'操作失敗，請確認權限、旅程狀態與資料。');void client.invalidateQueries({queryKey:['trip',trip.id]});}});
 const run=(action:string,payload:Record<string,unknown>)=>mutation.mutateAsync({action,payload});
 const writable=!disabled && ['planning','ongoing'].includes(trip.manual_lifecycle??trip.lifecycle??'') && !!data?.eligible.some(m=>m.member_id===myId);
 useDndMonitor({onDragEnd:({active,over})=>{
  if (!writable || mutation.isPending || !planId || planId!==trip.active_plan_id || active.data.current?.type!=='PretripCandidate' || !over?.id.toString().startsWith('cell-')) return;
  const slot=over.data.current;
  if (slot?.day===undefined || !slot.time) return;
  void run('place',{candidateId:(active.data.current.item as BucketItem).id,planId,day:slot.day,time:slot.time}).catch(()=>{});
 }});
 if(query.isPending) return <p role="status" className="p-3">載入候選與方案…</p>;
 if(query.isError) return <div role="alert" className="p-3">候選與方案載入失敗<Button onClick={()=>query.refetch()}>重試</Button></div>;
 if(!data) return null;
 const visible=data.candidates.filter(c=>(!listId||data.links.some(l=>l.list_id===listId&&l.candidate_id===c.id))&&(showPlaced||!placementCount(data.items,c.id,planId)));
 const selectedItems=data.items.filter(i=>i.plan_id===planId);
 return <section ref={setPoolNodeRef} aria-label="候選與方案" className="p-3 space-y-3 text-sm overflow-y-auto">
  <h3 className="font-bold">備選池與方案</h3>
  {error&&<p role="alert">{error}</p>}
  <div className="flex flex-wrap gap-2"><select aria-label="目前方案" className={field} value={planId??''} onChange={e=>setSelected(e.target.value)}><option value="" disabled>尚無方案</option>{data.plans.map(p=><option key={p.id} value={p.id}>{p.name}{p.id===trip.active_plan_id?'（正式）':''}</option>)}</select><Button size="sm" onClick={()=>setCompare(true)}>比較方案</Button></div>
  <fieldset disabled={!writable||mutation.isPending} className="space-y-2">
   <div className="flex gap-2"><Input aria-label="新方案名稱" placeholder="方案 A／B／C" value={name} onChange={e=>setName(e.target.value)}/><Button size="sm" disabled={!name.trim()||data.plans.length>=3} onClick={()=>{void run('create_plan',{name}).then(r=>{setSelected(r.id);setName('');}).catch(()=>{});}}>建立方案</Button></div>
   <Button size="sm" onClick={()=>{setEstimateCurrency(destination.segment?.currency??(Object.hasOwn(currencyExponents,trip.base_currency??'')?trip.base_currency as Currency:'TWD'));setAdd(true);}}>新增候選</Button>
   <label className="block">安排至第幾天<Input aria-label="安排天數" type="number" min="0" max={trip.end_date?Math.round((Date.parse(trip.end_date)-Date.parse(trip.start_date))/86400000)+1:1} value={day} onChange={e=>setDay(Number(e.target.value))}/></label>
  </fieldset>
  <label className="block"><input type="checkbox" checked={showPlaced} onChange={e=>setShowPlaced(e.target.checked)}/> 顯示已安排</label>
  <select aria-label="候選清單" className={field} value={listId} onChange={e=>setListId(e.target.value)}><option value="">全部候選</option>{data.lists.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select>
  <div className="flex gap-2"><Input aria-label="新清單名稱" value={listName} onChange={e=>setListName(e.target.value)}/><Button size="sm" disabled={!writable||mutation.isPending||!listName.trim()} onClick={()=>{void run('create_list',{name:listName}).then(()=>setListName('')).catch(()=>{});}}>建立清單</Button></div>
  {visible.map(c=>{
   const tally=voteTally(data.votes,c.id,data.eligible.map(m=>m.member_id)),count=placementCount(data.items,c.id,planId),mine=data.votes.find(v=>v.candidate_id===c.id&&v.member_id===myId),note=data.notes.find(n=>n.candidate_id===c.id);
   return <Card key={c.id} data-testid={`candidate-${c.id}`} className="space-y-2">
    <h4 className="font-bold">{c.title}</h4><CandidateDragHandle item={c} disabled={!writable||mutation.isPending||!planId||planId!==trip.active_plan_id}/><p>{candidateCategories[c.category as keyof typeof candidateCategories]??c.category} · {c.address??'地址未定'}</p><p>{count?`已安排 ${count} 次`:(intentions[c.intent as keyof typeof intentions]??'待討論')} · 預估 {c.price==null?'未知':`${c.price} ${c.price_currency??trip.base_currency??''}`}</p>
    {note?.note&&<p>我的私人備註：{note.note}</p>}{note?.source_url&&<p>我的私人來源：{note.source_url}</p>}
    <CandidateSources tripId={trip.id} candidateId={c.id}/><p aria-label="投票摘要">{preferences.map((p,i)=>`${p.label} ${tally.counts[i]}`).join('／')} · 已投 {tally.replied}／{tally.total} · 未投票 {tally.missing.length}</p>
    {!!tally.missing.length&&<p>尚未回覆：{data.eligible.filter(m=>tally.missing.includes(m.member_id)).map(m=>m.nickname).join('、')}</p>}
    <fieldset disabled={!writable||mutation.isPending}><label>我的意見<select aria-label={`${c.title} 我的意見`} className={field} value={mine?.preference??''} onChange={e=>{void run('vote',{candidateId:c.id,preference:e.target.value===''?null:Number(e.target.value)}).catch(()=>{});}}><option value="">未投票／撤回</option>{preferences.map(p=><option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
    {RECYCLE_BIN&&<Button size="sm" variant="danger" aria-label={`刪除候選 ${c.title}`} onClick={()=>{void run('recycle_candidate',{id:c.id}).catch(()=>{});}}>移至回收桶</Button>}
    <Button size="sm" disabled={!planId} onClick={()=>{void run('place',{candidateId:c.id,planId,day}).catch(()=>{});}}>安排至此方案</Button>
    {data.lists.map(l=><label key={l.id} className="block"><input type="checkbox" checked={data.links.some(x=>x.list_id===l.id&&x.candidate_id===c.id)} onChange={e=>{void run(e.target.checked?'list_add':'list_remove',{candidateId:c.id,listId:l.id}).catch(()=>{});}}/> {l.name}</label>)}
    </fieldset>
   </Card>;
  })}
  <h4 className="font-bold">此方案安排</h4>
  {selectedItems.map(i=><div key={i.id} className="flex gap-2 items-center"><span>Day {i.day} · {i.location} · {i.start_time??'時間未定'}</span>{i.candidate_id&&<Button size="sm" variant="ghost" disabled={!writable||mutation.isPending} onClick={()=>{void run('unplace',{itemId:i.id}).catch(()=>{});}}>移除此安排</Button>}</div>)}
  <Modal isOpen={compare} onClose={()=>setCompare(false)} title="比較方案"><div className="space-y-3">{data.plans.map(p=>{
   const stats=planComparison(data.items,p.id,data.candidates);
   return <Card key={p.id}><h4 className="font-bold">{p.name}{p.id===trip.active_plan_id?'（正式）':''}</h4><p>{stats.days} 天 · {stats.count} 項 · 預估 {(DESTINATIONS||data.candidates.some(c=>c.price_currency))?data.items.filter(i=>i.plan_id===p.id&&i.candidate_id).map(i=>{const c=data.candidates.find(c=>c.id===i.candidate_id);return c?.price==null?'未知':`${c.price} ${c.price_currency??trip.base_currency??''}`;}).join(' + ')||'未知':stats.cost==null?'未知':`${stats.cost} ${trip.base_currency??''}`}</p><p>每人預估、步行距離、交通時間、必去覆蓋率、自由活動：未知</p><p>固定訂單共用，切換不複製。</p><Button size="sm" disabled={!writable||trip.organizer_member_id!==myId||mutation.isPending||trip.active_plan_id===p.id} onClick={()=>{void run('apply',{planId:p.id}).then(()=>{setSelected(p.id);setCompare(false);}).catch(()=>{});}}>選用 {p.name}</Button></Card>;
  })}{error&&<p role="alert">{error}</p>}</div></Modal>
  <Modal isOpen={add} onClose={()=>setAdd(false)} title="新增候選"><form className="space-y-3" onSubmit={e=>{e.preventDefault();void run('candidate',{...form,currency:estimateCurrency,price:form.price===''?null:Number(form.price),lat:form.lat===''?null:Number(form.lat),lng:form.lng===''?null:Number(form.lng)}).then(()=>{setAdd(false);setForm(emptyCandidate);}).catch(()=>{});}}>
   {DESTINATIONS&&<label>候選幣別<select aria-label="候選幣別" className={field} value={estimateCurrency} onChange={e=>setEstimateCurrency(e.target.value as Currency)}>{Object.keys(currencyExponents).map(c=><option key={c}>{c}</option>)}</select></label>}
   <label>名稱<Input required aria-label="候選名稱" value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label>
   <label>分類<select aria-label="候選分類" className={field} value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{Object.entries(candidateCategories).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   <label>意向<select className={field} value={form.intent} onChange={e=>setForm({...form,intent:e.target.value})}>{Object.entries(intentions).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   {([['price','預估價格'],['address','地址'],['lat','緯度'],['lng','經度'],['sourceUrl','可分享來源網址'],['privateNote','私人備註'],['privateSourceUrl','私人來源網址']] as const).map(([k,label])=><label className="block" key={k}>{label}<Input aria-label={label} type={['price','lat','lng'].includes(k)?'number':k.includes('Url')?'url':'text'} step="any" min={k==='price'?0:undefined} value={form[k]} onChange={e=>setForm({...form,[k]:e.target.value})}/></label>)}
   <Button type="submit" disabled={!writable||mutation.isPending}>儲存候選</Button>{error&&<p role="alert">{error}</p>}
  </form></Modal>
 </section>;
}
