'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/features/auth/hooks/useSession';
import { captureSessionOperation, isSessionChangedError, type SessionOperation } from '@/features/auth/sessionBoundary';
import { membershipEnabled } from '@/features/management/hooks';
import OneTimeLink from '@/features/management/OneTimeLink';
import { Button, Card, Disclosure } from '@/components/ui';
import Modal from '@/components/Modal';
import { installMatesTools, type ModelContext } from './webmcp';
import { matesApi, type TidyRow } from './api';
import { itemValue, itemOnDate, statuses, summaryLabels, type SharedItem } from './model';
import SummaryForm, { emptyValue } from './SummaryForm';
import PasteResults from './PasteResults';
import './mates.css';
interface Action {label:string;operation:SessionOperation;request:string;run:(op:SessionOperation,request:string)=>Promise<unknown>}
export default function MatesPanel({tripId,date}:{tripId:string;date?:string}) {
 const {session}=useSession();
 if(!membershipEnabled || !session)return null;
 return <Panel key={`${session.user.id}:${tripId}`} tripId={tripId} date={date} account={session.user.id} />;
}
function Panel({tripId,account,date}:{tripId:string;account:string;date?:string}) {
 const query=useQuery({queryKey:['travel-mates',account,tripId],queryFn:()=>matesApi.read(tripId),retry:false,refetchInterval:5000,refetchOnWindowFocus:'always',gcTime:0});
 const [action,setAction]=useState<Action|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[token,setToken]=useState<string|null>(null);
 const [edit,setEdit]=useState<{item:SharedItem|null;kind:'flight'|'lodging'}|null>(null);
 const [tidy,setTidy]=useState<{rows:TidyRow[];operation:SessionOperation;request:string}|null>(null);
 const toolsReady=!query.isError && !!query.data;
 useEffect(()=>{
  if(date || !toolsReady)return;
  const cleanup=installMatesTools({get modelContext(){return (navigator as Navigator & {modelContext?:ModelContext}).modelContext;},get toolManager(){return (window as Window & {toolManager?:ModelContext}).toolManager;}},tripId,matesApi,window.location.origin);
  window.addEventListener('pagehide',cleanup);
  return ()=>{window.removeEventListener('pagehide',cleanup);cleanup();};
 },[account,tripId,date,toolsReady]);
 const refresh=()=>query.refetch({throwOnError:true});
 function ask(label:string,run:Action['run']) {setError('');setAction({label,run,operation:captureSessionOperation(),request:crypto.randomUUID()});}
 async function confirm() {
  if(!action)return;
  setBusy(true);setError('');
  try {await action.operation.run(()=>action.run(action.operation,action.request));setAction(null);await action.operation.run(refresh);setNotice('已更新，旅伴重新整理後即可看到。');}
  catch(e) {if(!isSessionChangedError(e))setError((e as Error).message);}
  finally {if(!action.operation.signal.aborted)setBusy(false);}
 }
 if(query.isPending)return <section className="mates" aria-label="共同行程"><p role="status">載入共同行程…</p></section>;
 if(query.isError)return <section className="mates" aria-label="共同行程"><Card><p role="alert">{query.error.message}</p><Button onClick={()=>void query.refetch()}>重新確認旅程資格</Button></Card></section>;
 const data=query.data,person=(id:string|null)=>data.participants.find(p=>p.id===id)?.nickname??'未指派';
 const visibleItems=date?data.items.filter(i=>itemOnDate(i,date)):data.items;
 if(date && !visibleItems.length)return null;
 return <section className="mates" aria-label={date?'本日共同行程':'共同行程'}>
  {!date && <header><div><h2>一起安排這趟旅程</h2><p className="mates-muted">本趟旅伴共同安排。負責人與主要安排者只表示分工。</p></div><div className="mates-actions"><Button variant="secondary" onClick={()=>setEdit({item:null,kind:'flight'})}>新增共享航班</Button><Button onClick={()=>setEdit({item:null,kind:'lodging'})}>新增共享住宿</Button></div></header>}
  {date && <h2>本日共同行程</h2>}
  {!date && <Card><label>主要安排者<select value={data.planner.member_id??''} onChange={e=>{const member=e.target.value||null;ask(`主要安排者：${person(data.planner.member_id)} → ${person(member)}。這不會更改管理權。`,(op,request)=>matesApi.planner(tripId,member,data.planner.version,request,op));}}><option value="">未指派</option>{data.participants.map(p=><option key={p.id} value={p.id}>{p.nickname}{p.id===data.me?'（我）':''}</option>)}</select></label><p className="mates-muted">任何旅伴都能更換此標示。</p></Card>}
  <div className="mates-grid">{!visibleItems.length && <Card><h3>還沒有共享摘要</h3><p>新增航班或住宿會自動出現在這裡；既有資料可先預覽整理。</p></Card>}{visibleItems.map(item=><Card key={item.id} className="mates-card">
   <header><h3>{item.summary.name}</h3><span className="ui-chip">{statuses[item.status]}</span></header>
   {item.kind==='flight'?<div className="mates-route"><div><strong>{item.summary.dep_airport} {item.summary.dep_terminal && `T${item.summary.dep_terminal}`}</strong><p>{item.summary.dep_local.replace('T',' ')}</p><small>{item.summary.dep_tz}</small></div><div><strong>{item.summary.arr_airport} {item.summary.arr_terminal && `T${item.summary.arr_terminal}`}</strong><p>{item.summary.arr_local.replace('T',' ')}</p><small>{item.summary.arr_tz}</small></div></div>:<><p>{item.summary.check_in} 入住 ～ {item.summary.check_out} 退房</p>{item.summary.address && <p>{item.summary.address}</p>}{item.summary.description && <p>{item.summary.description}</p>}</>}
   <p>負責人：{person(item.assignee)}</p>
   <div className="mates-actions"><Button variant="secondary" disabled={item.assignee===data.me} onClick={()=>ask(`由你負責「${item.summary.name}」？`,(op,request)=>matesApi.write(tripId,item.id,item.version,request,'manual',{...itemValue(item),assignee:data.me},op))}>我來負責</Button>{!item.source_id && <Button variant="ghost" onClick={()=>setEdit({item,kind:item.kind})}>編輯摘要</Button>}{item.summary.map_url && <a className="ui-btn ui-btn-soft" href={item.summary.map_url} target="_blank" rel="noopener noreferrer">開地圖</a>}{item.summary.website_url && <a href={item.summary.website_url} target="_blank" rel="noopener noreferrer">網站介紹</a>}</div>
   <label>指派給…<select value={item.assignee??''} onChange={e=>{const member=e.target.value||null;ask(`「${item.summary.name}」負責人：${person(item.assignee)} → ${person(member)}`,(op,request)=>matesApi.write(tripId,item.id,item.version,request,'manual',{...itemValue(item),assignee:member},op));}}><option value="">未指派</option>{data.participants.map(p=><option key={p.id} value={p.id}>{p.nickname}{p.id===data.me?'（我）':''}</option>)}</select></label>
   <label>{item.kind==='lodging'?'更新訂房狀態':'更新預訂狀態'}<select value={item.status} onChange={e=>{const status=e.target.value as SharedItem['status'];ask(`「${item.summary.name}」：${statuses[item.status]} → ${statuses[status]}`,(op,request)=>matesApi.write(tripId,item.id,item.version,request,'manual',{...itemValue(item),status},op));}}>{Object.entries(statuses).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  </Card>)}</div>
  {!date && <Card><Button variant="secondary" disabled={busy} onClick={async()=>{
   const operation=captureSessionOperation();setBusy(true);setError('');
   try{const rows=await matesApi.tidyPreview(tripId,operation);setTidy({rows,operation,request:crypto.randomUUID()});}
   catch(e){if(!isSessionChangedError(e))setError((e as Error).message);}
   finally{if(!operation.signal.aborted)setBusy(false);}
  }}>整理既有航班與住宿</Button><p className="mates-muted">先預覽公開摘要，再一次確認。私人票夾與憑證仍保密。</p></Card>}
  <Modal isOpen={!!tidy} title="整理既有航班與住宿" onClose={()=>{if(!busy)setTidy(null);}}>{tidy && <div className="mates">
   <p>以下 {tidy.rows.length} 筆公開資訊將讓本趟旅伴看見；全部先標為待確認、未指派。</p>
   <ul>{tidy.rows.map(row=><li key={row.source_id}><strong>{row.summary.name}</strong><dl>{Object.entries(row.summary).filter(([k,v])=>k!=='name' && v).map(([k,v])=><div key={k}><dt>{summaryLabels[k]??k}</dt><dd>{v}</dd></div>)}</dl></li>)}</ul>
   {error && <p role="alert">{error}</p>}
   <div className="mates-actions"><Button disabled={busy || !tidy.rows.length} onClick={async()=>{
    setBusy(true);setError('');
    try{await matesApi.tidy(tripId,tidy.rows,tidy.request,tidy.operation);await tidy.operation.run(refresh);setTidy(null);setNotice('已整理公開摘要。');}
    catch(e){if(!isSessionChangedError(e))setError((e as Error).message);}
    finally{if(!tidy.operation.signal.aborted)setBusy(false);}
   }}>確認整理全部摘要</Button><Button variant="secondary" disabled={busy} onClick={()=>setTidy(null)}>取消</Button></div>
  </div>}</Modal>
  {!date && <Disclosure summary="貼上 AI 整理結果"><PasteResults tripId={tripId} data={data} refresh={refresh} /></Disclosure>}
  {!date && data.organizer && <Disclosure summary="邀請新旅伴">
   <p>每條連結只能加入一人，7 天後過期。請只傳給受邀朋友；朋友以自己的 Google 帳號登入後加入本趟旅程。</p>
   <Button disabled={busy} onClick={async()=>{
    const op=captureSessionOperation();setBusy(true);setError('');
    try{const r=await matesApi.invite(tripId,op);setToken(r.token);await op.run(refresh);}
    catch(e){if(!isSessionChangedError(e))setError((e as Error).message);}
    finally{if(!op.signal.aborted)setBusy(false);}
   }}>建立單次邀請連結</Button>
   {token && <OneTimeLink token={token} onDismiss={()=>setToken(null)} />}
   {data.invites.filter(i=>!i.revoked_at && !i.used_count).map((i,n)=><div className="mates-actions" key={i.id}><span>未使用邀請 {n+1} · 有效至 {new Date(i.expires_at).toLocaleDateString('zh-TW')}</span><Button variant="ghost" onClick={()=>ask('撤銷此邀請連結？',op=>matesApi.revoke(i.id,op))}>撤銷邀請</Button></div>)}
  </Disclosure>}
  {!date && <Disclosure summary={`變更紀錄（${data.history.length}）`}>
   {data.history.map(h=>{
    const current=h.entity_kind==='item'?data.items.find(i=>i.id===h.entity_id)?.version:data.planner.version;
    const canUndo=h.actor===data.me && current===h.after.version;
    return <div className="mates-diff" key={h.id}><p>{person(h.actor)} · {(h.origin==='paste' || h.origin==='ai')?'本人確認 AI 整理':h.origin==='undo'?'復原':h.origin==='share'?'分享摘要':'手動更新'} · {new Date(h.confirmed_at).toLocaleString('zh-TW')}</p>
     {h.entity_kind==='item'?<><strong>{h.after.summary?.name}</strong><p>狀態：{h.before?statuses[h.before.status]:'新增'} → {statuses[h.after.status]}</p><p>負責人：{person(h.before?.assignee??null)} → {person(h.after.assignee)}</p>{Object.entries(h.after.summary??{}).filter(([k,v])=>h.before?.summary?.[k]!==v).map(([k,v])=><p key={k}>{summaryLabels[k]??'摘要'}：{h.before?.summary?.[k]||'未填'} → {v||'未填'}</p>)}</>:<p>主要安排者：{person(h.before?.member_id??null)} → {person(h.after.member_id??null)}</p>}
     {canUndo && <Button variant="secondary" onClick={()=>ask('復原這次變更？若項目已有後續修改，會拒絕復原。',(op,request)=>matesApi.undo(tripId,h.id,request,op))}>復原我的變更</Button>}
    </div>;
   })}
  </Disclosure>}
  {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
  <Modal isOpen={!!action} title="確認分工變更" onClose={()=>{if(!busy)setAction(null);}}><div className="mates"><p>{action?.label}</p><p className="mates-muted">你確認後，所有本趟旅伴可見，並留下可復原的紀錄。</p>{error && <p role="alert">{error}</p>}<div className="mates-actions"><Button disabled={busy} onClick={()=>void confirm()}>{busy?'更新中…':'確認更新'}</Button><Button variant="secondary" disabled={busy} onClick={()=>setAction(null)}>取消</Button></div></div></Modal>
  <Modal isOpen={!!edit} title={edit?.item?'編輯共享摘要':'新增共享摘要'} onClose={()=>setEdit(null)}>{edit && <SummaryForm key={edit.item?.id??edit.kind} initial={edit.item?itemValue(edit.item):emptyValue(edit.kind)} onCancel={()=>setEdit(null)} onSave={async(value,op,request)=>{await matesApi.write(tripId,edit.item?.id??null,edit.item?.version??0,request,'manual',value,op);await op.run(refresh);setEdit(null);}} />}</Modal>
 </section>;
}
