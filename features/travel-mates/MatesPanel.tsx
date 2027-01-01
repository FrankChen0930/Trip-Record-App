'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { localDate, localTime, airportCity, sharedTitle, sharedWhen, sharedZoneTitle } from './presentation';
import { useQuery } from '@tanstack/react-query';
import { historyGroups } from './booking-links';
import { useMates } from './MatesProvider';
import Link from 'next/link';
import { useSession } from '@/features/auth/hooks/useSession';
import { captureSessionOperation, isSessionChangedError, type SessionOperation } from '@/features/auth/sessionBoundary';
import { membershipEnabled } from '@/features/management/hooks';
import OneTimeLink from '@/features/management/OneTimeLink';
import { Button, Card, Disclosure } from '@/components/ui';
import Modal from '@/components/Modal';
import { matesApi, type TidyPreview } from './api';
import { itemValue, statuses, summaryLabels, type SharedItem } from './model';
import SummaryForm, { emptyValue } from './SummaryForm';
import { compareBookingStarts } from '../travel/booking-order';
import './mates.css';
interface Action {label:string;operation:SessionOperation;request:string;run:(op:SessionOperation,request:string)=>Promise<unknown>}
type Mode = 'wallet' | 'mates' | 'activity';
interface Props { tripId: string; mode: Mode; sourceContent?: (item: SharedItem) => ReactNode; bookings?: ReactNode; hasBookings?: boolean; addEntries?: ReactNode }
export default function MatesPanel({tripId,mode,sourceContent,bookings,hasBookings,addEntries}:Props) {
 const {session}=useSession();
 if(!membershipEnabled || !session)return <><BookingSection visible={!!hasBookings}>{bookings}</BookingSection>{addEntries && <Disclosure summary="新增">{addEntries}</Disclosure>}</>;
 return <Panel key={`${session.user.id}:${tripId}:${mode}`} tripId={tripId} mode={mode} sourceContent={sourceContent} bookings={bookings} hasBookings={hasBookings} addEntries={addEntries} account={session.user.id} />;
}
function BookingSection({visible,children}:{visible:boolean;children:ReactNode}) {
 return visible?<details className="ui-disclosure travel-bookings" open><summary>航班、住宿與交通</summary>{children}</details>:null;
}
function Panel({tripId,mode,sourceContent,bookings,hasBookings,addEntries,account}:Props & {account:string}) {
 const query=useMates()!;
 const preview=useQuery({queryKey:['mates-tidy-preview',account,tripId],queryFn:()=>matesApi.tidyPreview(tripId,captureSessionOperation()),enabled:mode==='wallet',retry:false,gcTime:0});
 const [action,setAction]=useState<Action|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[token,setToken]=useState<{id:string;value:string}|null>(null);
 const [edit,setEdit]=useState<{item:SharedItem|null;kind:'flight'|'lodging'}|null>(null);
 const [tidy,setTidy]=useState<({operation:SessionOperation;request:string} & TidyPreview)|null>(null);
 const focusedHash=useRef('');
 const refresh=async()=>{await query.refetch({throwOnError:true});if(mode==='wallet')await preview.refetch({throwOnError:true});};
 useEffect(()=>{
  if(mode!=='wallet' || !query.data || query.isError)return;
  const focus=()=>{
   const id=window.location.hash.slice(1);
   if(!id || focusedHash.current===id)return;
   const card=document.getElementById(id);
   if(card){focusedHash.current=id;card.scrollIntoView({block:'center',behavior:'auto'});card.focus({preventScroll:true});}
  };
  const frame=requestAnimationFrame(focus);window.addEventListener('hashchange',focus);
  return ()=>{cancelAnimationFrame(frame);window.removeEventListener('hashchange',focus);};
 },[mode,query.data,query.isError]);
 const tidyBusy=useRef(false);
 const [savedTidy,setSavedTidy]=useState<{message:string;operation:SessionOperation}|null>(null);
 const [tidyReloadFailed,setTidyReloadFailed]=useState(false),[tidyUncertain,setTidyUncertain]=useState(false);
 async function reloadTidy() {
  if(!savedTidy || tidyBusy.current)return;
  tidyBusy.current=true;setBusy(true);
  try{await savedTidy.operation.run(refresh);setTidyReloadFailed(false);}
  catch(e){if(!isSessionChangedError(e))setTidyReloadFailed(true);}
  finally{tidyBusy.current=false;if(!savedTidy.operation.signal.aborted)setBusy(false);}
 }
 const tidyResult=savedTidy && <div><p role="status">{tidyReloadFailed || query.isError?'已儲存，重新載入失敗':savedTidy.message}</p>{(tidyReloadFailed || query.isError) && <Button disabled={busy} onClick={()=>void reloadTidy()}>重新載入摘要</Button>}</div>;
 function ask(label:string,run:Action['run']) {setError('');setAction({label,run,operation:captureSessionOperation(),request:crypto.randomUUID()});}
 async function confirm() {
  if(!action)return;
  setBusy(true);setError('');
  try {await action.operation.run(()=>action.run(action.operation,action.request));setAction(null);await action.operation.run(refresh);setNotice('已更新，旅伴重新整理後即可看到。');}
  catch(e) {if(!isSessionChangedError(e))setError((e as Error).message);}
  finally {if(!action.operation.signal.aborted)setBusy(false);}
 }
 if(query.isPending)return <section className="mates" aria-label="共同行程"><p role="status">載入共同行程…</p><BookingSection visible={!!hasBookings}>{bookings}</BookingSection>{addEntries && <Disclosure summary="新增">{addEntries}</Disclosure>}</section>;
 if(query.isError)return <section className="mates" aria-label="共同行程"><Card>{savedTidy?tidyResult:<><p role="alert">{query.error.message}</p><Button onClick={()=>void query.refetch()}>重新確認旅程資格</Button></>}</Card><BookingSection visible={!!hasBookings}>{bookings}</BookingSection>{addEntries && <Disclosure summary="新增">{addEntries}</Disclosure>}</section>;
 const data=query.data,person=(id:string|null)=>data.participants.find(p=>p.id===id)?.nickname??'未指派';
 const visibleItems=mode==='wallet'?[...data.items].sort(compareBookingStarts):[];
 const operations=mode==='activity'?historyGroups(data.history):[];
 return <section className="mates" aria-label={mode==='mates'?'旅伴管理':mode==='activity'?'操作紀錄':'共同訂位'}>
  {mode==='mates' && <>
   <Card><h2>本趟旅伴（{data.participants.length}）</h2><ul>{data.participants.map(p=><li key={p.id}>{p.nickname}{p.id===data.me?'（我）':''}</li>)}</ul></Card>
   <Card><label>主要安排者<select value={data.planner.member_id??''} onChange={e=>{const member=e.target.value||null;ask(`主要安排者：${person(data.planner.member_id)} → ${person(member)}。這不會更改管理權。`,(op,request)=>matesApi.planner(tripId,member,data.planner.version,request,op));}}><option value="">未指派</option>{data.participants.map(p=><option key={p.id} value={p.id}>{p.nickname}{p.id===data.me?'（我）':''}</option>)}</select></label><p className="mates-muted">只標示分工，不變更管理權、乘客、入住者或付款人。</p></Card>
   <Card><h2>分工</h2>{data.items.length?data.items.map(item=><p key={item.id}><Link className="ui-btn ui-btn-ghost" href={`/trip/${tripId}/wallet#shared-${item.id}`}>{item.summary.name} · {person(item.assignee)} · {statuses[item.status]}</Link></p>):<p>新增航班或住宿後，可在票夾指派負責人。</p>}</Card>
  </>}
  {mode==='wallet' && !savedTidy && preview.isLoading && <p role="status">確認待整理項目中…</p>}
  {mode==='wallet' && !savedTidy && preview.isError && <Card><p role="alert">無法讀取待整理項目。</p><Button variant="secondary" onClick={()=>void preview.refetch()}>重試讀取待整理項目</Button></Card>}
  {mode==='wallet' && !savedTidy && !!preview.data?.rows.length && <Card><Button variant="secondary" disabled={busy || tidyUncertain || tidyReloadFailed} onClick={async()=>{
   const operation=captureSessionOperation();setBusy(true);setError('');setSavedTidy(null);setTidyReloadFailed(false);setTidyUncertain(false);
   try{const preview=await matesApi.tidyPreview(tripId,operation);setTidy({...preview,operation,request:crypto.randomUUID()});}
   catch(e){if(!isSessionChangedError(e))setError((e as Error).message);}
   finally{if(!operation.signal.aborted)setBusy(false);}
  }}>整理既有航班與住宿（{preview.data.rows.length} 筆）</Button><p className="mates-muted">先預覽公開摘要，再一次確認。私人票夾與憑證仍保密。</p></Card>}


  <BookingSection visible={mode==='wallet' && (!!hasBookings || visibleItems.length>0)}>
  <div className="mates-grid">{visibleItems.map(item=><Card key={item.id} id={`shared-${item.id}`} tabIndex={-1} className="mates-card" style={{overflow:'visible'}}>
   {sourceContent?.(item) || <><header><h3>{item.summary.name}</h3></header>
   {item.kind==='flight'?<div className="mates-route"><div><strong><span className="travel-token">{item.summary.dep_airport}</span>{item.summary.dep_terminal && <span className="travel-token">T{item.summary.dep_terminal}</span>}</strong><p title={item.summary.dep_tz} aria-label={`${localTime(item.summary.dep_local)} ${item.summary.dep_tz}`}><span className="travel-token">{localTime(item.summary.dep_local)}</span><span>{airportCity(item.summary.dep_airport)}</span></p></div><span aria-hidden="true">→</span><div><strong><span className="travel-token">{item.summary.arr_airport}</span>{item.summary.arr_terminal && <span className="travel-token">T{item.summary.arr_terminal}</span>}</strong><p title={item.summary.arr_tz} aria-label={`${localTime(item.summary.arr_local)} ${item.summary.arr_tz}`}><span className="travel-token">{localTime(item.summary.arr_local,item.summary.dep_local.slice(0,10)!==item.summary.arr_local.slice(0,10))}</span><span>{airportCity(item.summary.arr_airport)}</span></p></div></div>:<><p>{localDate(item.summary.check_in)} 入住 ～ {localDate(item.summary.check_out)} 退房</p>{item.summary.address && <p>{item.summary.address}</p>}{item.summary.description && <p>{item.summary.description}</p>}</>}
   </>}
   <label className="mates-assignee"><span>負責人：</span><select aria-label={`${item.summary.name} 負責人`} value={item.assignee??''} onChange={e=>{const member=e.target.value||null;ask(`「${item.summary.name}」負責人：${person(item.assignee)} → ${person(member)}`,(op,request)=>matesApi.write(tripId,item.id,item.version,request,'manual',{...itemValue(item),assignee:member},op));}}><option value="">未指派</option>{data.participants.map(p=><option key={p.id} value={p.id}>{p.nickname}{p.id===data.me?'（我）':''}</option>)}</select></label>
   <div className="ui-segment mates-status" role="group" aria-label={`${item.summary.name} 預訂狀態`}>{Object.entries(statuses).map(([k,v])=><button type="button" key={k} aria-pressed={item.status===k} onClick={()=>{if(item.status===k)return;const status=k as SharedItem['status'];ask(`「${item.summary.name}」：${statuses[item.status]} → ${statuses[status]}`,(op,request)=>matesApi.write(tripId,item.id,item.version,request,'manual',{...itemValue(item),status},op));}}>{v}</button>)}</div>
   {(!item.source_id || item.summary.map_url || item.summary.website_url) && <div className="mates-actions">{!item.source_id && <Button variant="ghost" onClick={()=>setEdit({item,kind:item.kind})}>編輯摘要</Button>}{item.summary.map_url && <a className="ui-btn ui-btn-soft" href={item.summary.map_url} target="_blank" rel="noopener noreferrer">開地圖</a>}{item.summary.website_url && <a className="ui-btn ui-btn-ghost" href={item.summary.website_url} target="_blank" rel="noopener noreferrer">網站介紹</a>}</div>}
  </Card>)}</div>
  {bookings}
  </BookingSection>
  {mode==='wallet' && <Disclosure summary="新增">
   {addEntries}
   <p className="mates-muted">只需分工、不建立訂單？新增獨立共同摘要。</p>
   <div className="mates-actions"><Button variant="secondary" onClick={()=>setEdit({item:null,kind:'flight'})}>新增共享航班</Button><Button variant="secondary" onClick={()=>setEdit({item:null,kind:'lodging'})}>新增共享住宿</Button></div>
  </Disclosure>}
  <Modal isOpen={!!tidy} title="整理既有航班與住宿" onClose={()=>{if(!busy && !tidyUncertain)setTidy(null);}}>{tidy && <div className="mates">
   <p>以下 {tidy.rows.length} 筆公開資訊將讓本趟旅伴看見；全部先標為待確認、未指派。</p>
   {!tidy.rows.length && <p role="status">目前沒有待整理的航班或住宿。</p>}
   <ul className="mates-tidy-list">{tidy.rows.map(row=><li key={row.source_id} title={sharedZoneTitle(row)}>{row.kind==='flight'?'航班':'住宿'} <strong>{sharedTitle(row)}</strong> {sharedWhen(row)}</li>)}</ul>
   <p className="mates-muted">只整理公開摘要；私人票夾與憑證仍保密。</p>
   {error && <p role="alert">{error}</p>}
   {error && !tidyUncertain && <Button disabled={busy} onClick={async()=>{
    setBusy(true);setError('');
    try{const preview=await matesApi.tidyPreview(tripId,tidy.operation);setTidy({...preview,operation:tidy.operation,request:crypto.randomUUID()});}
    catch(e){if(!isSessionChangedError(e))setError((e as Error).message);}
    finally{if(!tidy.operation.signal.aborted)setBusy(false);}
   }}>重新預覽</Button>}
   <div className="mates-actions"><Button disabled={busy || !tidy.rows.length} onClick={async()=>{
    if(tidyBusy.current)return;
    tidyBusy.current=true;setBusy(true);setError('');
    try{
     const result=await matesApi.tidy(tripId,tidy,tidy.request,tidy.operation);
     if(result.item_ids.length!==tidy.rows.length || new Set(result.item_ids).size!==tidy.rows.length || result.item_ids.some(id=>!id))throw new Error('INVALID_TIDY_RECEIPT');
     const flights=tidy.rows.filter(r=>r.kind==='flight').length,lodgings=tidy.rows.length-flights;
     // Commit is acknowledged before attempting a separate read.
     setSavedTidy({message:`已整理 ${flights} 班航班、${lodgings} 間住宿`,operation:tidy.operation});setTidy(null);setTidyUncertain(false);
     try{await tidy.operation.run(refresh);setTidyReloadFailed(false);}
     catch(e){if(!isSessionChangedError(e))setTidyReloadFailed(true);}
    }
    catch(e){if(!isSessionChangedError(e)){
     const code=(e as {code?:string}).code;
     const known=!!code && ['MATES_CONFLICT','MATES_FORBIDDEN','MATES_INVALID','MATES_REPLAY_MISMATCH','MEMBER_INACTIVE','MATES_PRIVATE_OR_INVALID','MATES_PUBLIC_URL_REQUIRED','42501','40001','40P01'].includes(code);
     setTidyUncertain(!known);setError(known?(e as Error).message:`整理結果尚未確認。${code?(e as Error).message:'請確認連線後重試。'} 請以同一請求查核並重試，不會重複新增。`);
    }}
    finally{tidyBusy.current=false;if(!tidy.operation.signal.aborted)setBusy(false);}
   }}>{tidyUncertain?'查核並重試整理':'確認整理全部摘要'}</Button><Button variant="secondary" disabled={busy || tidyUncertain} onClick={()=>setTidy(null)}>取消</Button></div>
  </div>}</Modal>
  {mode==='mates' && data.organizer && <Disclosure summary="邀請新旅伴">
   <p>每條連結只能加入一人，7 天後過期。請只傳給受邀朋友；朋友以自己的 Google 帳號登入後加入本趟旅程。</p>
   <Button disabled={busy} onClick={async()=>{
    const op=captureSessionOperation();setBusy(true);setError('');
    try{const r=await matesApi.invite(tripId,op);setToken({id:r.id,value:r.token});await op.run(refresh);}
    catch(e){if(!isSessionChangedError(e))setError((e as Error).message);}
    finally{if(!op.signal.aborted)setBusy(false);}
   }}>建立單次邀請連結</Button>
   {token && !data.invites.some(i=>i.id===token.id && (i.revoked_at || i.used_count)) && <OneTimeLink token={token.value} onDismiss={()=>setToken(null)} />}
   {data.invites.filter(i=>!i.revoked_at && !i.used_count).map((i,n)=><div className="mates-actions" key={i.id}><span>未使用邀請 {n+1} · 有效至 {new Date(i.expires_at).toLocaleDateString('zh-TW')}</span><Button variant="ghost" onClick={()=>ask('撤銷此邀請連結？',op=>matesApi.revoke(i.id,op))}>撤銷邀請</Button></div>)}
  </Disclosure>}
  {mode==='activity' && !data.history.length && <Card><p>還沒有操作紀錄。更新分工或整理訂位後，會在這裡留下紀錄。</p></Card>}
  {mode==='activity' && <Disclosure open summary={`變更紀錄（${operations.length}）`}>
   {operations.map(group=><article className="mates-operation" key={group[0].id}>{group.map((h,index)=>{
    const current=h.entity_kind==='item'?data.items.find(i=>i.id===h.entity_id)?.version:data.planner.version;
    const canUndo=h.actor===data.me && current===h.after.version;
    return <div className="mates-diff" key={h.id}>{index===0 && <p>{person(h.actor)} · {(h.origin==='paste' || h.origin==='ai')?'本人確認 AI 整理':h.origin==='undo'?'復原':h.origin==='tidy'?'整理既有訂位':h.origin==='share'?'分享摘要':'手動更新'} · {new Date(h.confirmed_at).toLocaleString('zh-TW')}</p>}
     {h.entity_kind==='item'?<>{!h.before?<p><strong>{h.after.summary?.name}</strong> · {h.after.kind==='flight' && `${h.after.summary.dep_airport}→${h.after.summary.arr_airport} · `}{sharedWhen(h.after)} · {statuses[h.after.status]} · 負責人：{person(h.after.assignee)}</p>:<><strong>{h.after.summary?.name}</strong>
      {h.before.status!==h.after.status && <p>狀態：{statuses[h.before.status]} → {statuses[h.after.status]}</p>}
      {h.before.assignee!==h.after.assignee && <p>負責人：{person(h.before.assignee)} → {person(h.after.assignee)}</p>}
      {[...new Set([...Object.keys(h.before.summary??{}),...Object.keys(h.after.summary??{})])].filter(k=>(h.before?.summary?.[k]||'')!==(h.after.summary?.[k]||'')).map(k=><p key={k}>{summaryLabels[k]??'摘要'}：{h.before?.summary?.[k]||'未填'} → {h.after.summary?.[k]||'未填'}</p>)}
     </>}</>:(h.before?.member_id??null)!==(h.after.member_id??null) && <p>主要安排者：{person(h.before?.member_id??null)} → {person(h.after.member_id??null)}</p>}
     {canUndo && <Button variant="secondary" onClick={()=>ask('復原這次變更？若項目已有後續修改，會拒絕復原。',(op,request)=>matesApi.undo(tripId,h.id,request,op))}>復原我的變更</Button>}
    </div>;
   })}</article>)}
  </Disclosure>}
  {tidyResult}
  {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
  <Modal isOpen={!!action} title="確認分工變更" onClose={()=>{if(!busy)setAction(null);}}><div className="mates"><p>{action?.label}</p><p className="mates-muted">你確認後，所有本趟旅伴可見，並留下可復原的紀錄。</p>{error && <p role="alert">{error}</p>}<div className="mates-actions"><Button disabled={busy} onClick={()=>void confirm()}>{busy?'更新中…':'確認更新'}</Button><Button variant="secondary" disabled={busy} onClick={()=>setAction(null)}>取消</Button></div></div></Modal>
  <Modal isOpen={!!edit} title={edit?.item?'編輯共享摘要':'新增共享摘要'} onClose={()=>setEdit(null)}>{edit && <SummaryForm key={edit.item?.id??edit.kind} initial={edit.item?itemValue(edit.item):emptyValue(edit.kind)} onCancel={()=>setEdit(null)} onSave={async(value,op,request)=>{await matesApi.write(tripId,edit.item?.id??null,edit.item?.version??0,request,'manual',value,op);await op.run(refresh);setEdit(null);}} />}</Modal>
 </section>;
}
