'use client';
import {Button,Card,Notice} from '@/components/ui';
import './connections.css';
import {defaultConsent,consentDisabledReason} from './consent-options';
import CreatePreview, {type CreatePreviewData} from './CreatePreview';
import {operationLabels,modeLabels,type GrantMode} from './labels';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from '@/features/auth/hooks/useSession';
import { authFetch } from '@/lib/authFetch';
import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { supabase } from '@/lib/supabase/client';
interface ConsentData {collaborationReady:boolean;expiresInDays:number|null;client:string;redirect:string;operations:string[];trips:{id:string;name:string}[]}
interface Connection {mode:GrantMode;exclusions:string[];id:string;client:string;trips:string[];operations:string[];expiresAt:string|null;writeMode?:'direct'|'propose'|'read_only';revokedAt:string|null}
export default function ConnectionPage({mode,proposalId,tripId}:{mode:'consent'|'connections'|'proposal';proposalId?:string;tripId?:string}) {
 const [data,setData]=useState<Record<string,unknown>|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [trips,setTrips]=useState<string[]>([]),[ops,setOps]=useState<string[]>([]);
 const [grantMode,setGrantMode]=useState<GrantMode>('accessible'),[excluded,setExcluded]=useState<string[]>([]),[group,setGroup]=useState('');
 const [payer,setPayer]=useState(''),[splits,setSplits]=useState<Record<string,string>>({});
 const [writeMode,setWriteMode]=useState<'direct'|'propose'|'read_only'>('direct');
 const [editing,setEditing]=useState<string|null>(null);
 const reset=useCallback(()=>{setData(null);setTrips([]);setOps([]);setExcluded([]);setGroup('');setGrantMode('accessible');setEditing(null);setPayer('');setSplits({});setError('');setWriteMode('direct');},[]);
 const {session,loading}=useSession(reset);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  if(!session) return;
  const abort=new AbortController();
  const operation=captureSessionOperation();
  const url=mode==='consent'?`/api/ai/connect/consent${window.location.search}`:mode==='connections'?'/api/ai/connect/connections':`/api/ai/connect/proposals/${proposalId}`;
  void authFetch(url,{signal:abort.signal},operation).then(async r=>{const body=await operation.run(()=>r.json());operation.assert();if(!r.ok || (mode==='proposal' && (body.tripId??undefined)!==tripId)) throw new Error('無法讀取授權，請確認連結與登入帳號。');if(!abort.signal.aborted) {setData(body);if(mode==='consent') {const defaults=defaultConsent(body.operations);setOps(defaults.operations);setGrantMode(defaults.grantMode);setTrips(defaults.tripIds);setExcluded(defaults.excludedTripIds);setWriteMode(defaults.writeMode);}if(body.groups) setGroup(body.groups.find((g:{personal:boolean})=>g.personal)?.id??body.groups[0]?.id??'');}}).catch(e=>{if(!abort.signal.aborted) setError(e.message);});
  return ()=>abort.abort();
 },[session,mode,proposalId,tripId,revision]);
 async function submit(url:string,body?:unknown) {
  setBusy(true);setError('');
  try {const operation=captureSessionOperation();const r=await authFetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body??{})},operation);const result=await operation.run(()=>r.json());operation.assert();if(!r.ok) throw new Error('操作未完成，請重新讀取後再確認。');return result;}
  catch(e) {setError(e instanceof Error?e.message:'操作失敗');return null;} finally {setBusy(false);}
 }
 const stage1=mode==='proposal' && data && typeof data.operation==='string' && !data.unified && ['create_trip','add_flight','add_lodging','add_expense'].includes(data.operation)?data as unknown as CreatePreviewData:null;
 const consent=data as unknown as ConsentData|null;
 const consentReason=consentDisabledReason(busy,ops,grantMode,trips);
 return <main className="connection-page mx-auto max-w-2xl p-4 sm:p-6"><Card className="space-y-5">
  <h1 className="text-2xl font-bold">{mode==='consent'?'授權 AI 連線':mode==='connections'?'AI 連線設定':'確認 AI 提案'}</h1>
  <Link href="/">返回旅行紀錄</Link> · <Link href="/settings/connections">管理連線</Link>
  {busy && <p role="status">正在處理，請稍候。</p>}
  {error && <p role="alert">{error}</p>}
  {loading?<p>載入中…</p>:!session?<Button onClick={()=>void supabase.auth.signInWithOAuth({provider:'google',options:{redirectTo:window.location.href}})}>使用 Google 登入後繼續</Button>:<>
   <p>目前帳號：{session.user.email}</p>
   {mode==='consent' && consent && <>
    <p>連線名稱：{consent.client}（由外部平台提供，請核對）</p>
    <p>讓 {consent.client} 查詢你目前及未來可以存取的旅程，並依你的要求協助規劃。可復原的修改會留下紀錄並可撤銷；費用等重要操作仍需你在 App 確認。你可隨時在連線設定撤銷。</p>
    <label className="block"><input type="checkbox" checked={writeMode==='direct'} onChange={e=>setWriteMode(e.target.checked?'direct':'propose')}/>允許 AI 直接執行可復原的修改</label>
    <details><summary>進階設定</summary>
    <p className="break-all">平台回連網址：{consent.redirect}</p>
    <label className="block"><input type="checkbox" checked={writeMode==='read_only'} onChange={e=>setWriteMode(e.target.checked?'read_only':'propose')}/>僅允許查詢（唯讀）</label>
    {writeMode==='propose' && <p>所有修改都需要在 App 確認。</p>}
    <fieldset><legend>旅程範圍</legend>{Object.entries(modeLabels).filter(([value])=>value!=='created').map(([value,label])=><label className="block" key={value}><input type="radio" name="grantMode" value={value} checked={grantMode===value} onChange={()=>{setGrantMode(value as GrantMode);setTrips([]);setExcluded([]);}}/>{label}</label>)}</fieldset>
    <fieldset><legend>{grantMode==='trips'?'允許旅程':'排除旅程'}</legend>{consent.trips.map(t=><label className="block" key={t.id}><input type="checkbox" checked={(grantMode==='trips'?trips:excluded).includes(t.id)} onChange={e=>{const list=grantMode==='trips'?trips:excluded;const next=e.target.checked?[...list,t.id]:list.filter(id=>id!==t.id);if(grantMode==='trips') setTrips(next);else setExcluded(next);}}/>{t.name}</label>)}</fieldset>
    <fieldset><legend>操作</legend>{consent.operations.map(o=><label className="block" key={o}><input type="checkbox" checked={ops.includes(o)} onChange={e=>setOps(e.target.checked?[...ops,o]:ops.filter(v=>v!==o))}/>{operationLabels[o]??o}</label>)}</fieldset>
    </details>
    {consentReason && <Notice tone="warning" role="status">{consentReason}</Notice>}
    <Button className="connection-primary" disabled={!!consentReason} onClick={async()=>{const r=await submit('/api/ai/connect/consent',{query:window.location.search.slice(1),tripIds:trips,operations:ops,grantMode,excludedTripIds:excluded,writeMode});if(r?.redirect) window.location.assign(r.redirect);}}>連接旅行紀錄</Button> <Link className="ui-btn ui-btn-ghost" href="/">取消</Link>
   </>}
   {mode==='connections' && data && <ul>{(data.items as Connection[]).map(c=><li className="connection-entry" key={c.id}><strong>{c.client}</strong><p>範圍：{modeLabels[c.mode??'trips']}</p>{c.trips.length>0 && <p>指定旅程：{c.trips.map(id=>(data.trips as {id:string;name:string}[]).find(t=>t.id===id)?.name??'已無法存取的旅程').join('、')}</p>}{(c.exclusions??[]).length>0 && <p>排除旅程：{(c.exclusions??[]).map(id=>(data.trips as {id:string;name:string}[]).find(t=>t.id===id)?.name??'已無法存取的旅程').join('、')}</p>}<details><summary>已授權操作（{c.operations.length} 項）</summary><p>{c.operations.map(o=>operationLabels[o]??o).join('、')}</p></details><p>修改方式：{c.writeMode==='direct'?'可復原修改直接執行':c.writeMode==='read_only'?'唯讀':'所有修改需要確認'}</p><p>到期：{c.expiresAt?new Date(c.expiresAt).toLocaleString('zh-TW',{hour12:false}):'持續使用有效；閒置 90 天後需重新連接'}</p>{c.expiresAt && !c.revokedAt && <p className="connection-hint">重新連線即可改為長期連線</p>}{c.revokedAt?<p>已撤銷</p>:<><Button variant="secondary" disabled={busy} onClick={()=>{setEditing(c.id);setTrips(c.trips);setExcluded(c.exclusions??[]);}}>調整旅程</Button> <Button variant="danger" disabled={busy} onClick={async()=>{if(await submit('/api/ai/connect/connections',{grantId:c.id})) setRevision(v=>v+1);}}>撤銷連線</Button>{editing===c.id && <fieldset><legend>調整指定清單與排除清單</legend>{(data.trips as {id:string;name:string}[]).map(t=><div key={t.id}>{t.name} <label><input type="checkbox" checked={trips.includes(t.id)} onChange={e=>setTrips(e.target.checked?[...trips,t.id]:trips.filter(id=>id!==t.id))}/>指定</label> <label><input type="checkbox" checked={excluded.includes(t.id)} onChange={e=>setExcluded(e.target.checked?[...excluded,t.id]:excluded.filter(id=>id!==t.id))}/>排除</label></div>)}<Button disabled={busy} onClick={async()=>{if(await submit('/api/ai/connect/connections',{grantId:c.id,tripIds:trips,excludedTripIds:excluded})) {setEditing(null);setRevision(v=>v+1);}}}>儲存範圍</Button></fieldset>}</>}</li>)}</ul>}
   {stage1 && <>{stage1.result?<><p>已完成。收據：{stage1.result.authorizationId}</p><Link href={`/trip/${stage1.result.tripId}`}>前往旅程</Link></>:<><CreatePreview data={stage1}/>{stage1.operation==='add_expense' && <fieldset><legend>付款與自訂分帳</legend><label>付款人 <select value={payer} onChange={e=>setPayer(e.target.value)}><option value="">請選擇</option>{stage1.members?.map(m=><option key={m.id} value={m.name}>{m.name}</option>)}</select></label>{stage1.members?.map(m=><div key={m.id}><label><input type="checkbox" checked={Object.hasOwn(splits,m.name)} onChange={e=>setSplits(old=>{if(e.target.checked) return {...old,[m.name]:''};const next={...old};delete next[m.name];return next;})}/>{m.name}</label>{Object.hasOwn(splits,m.name) && <label>分攤金額 <input type="number" min="0" step={['KRW','JPY'].includes(stage1.content.expense?.currency??'')?'1':'0.01'} value={splits[m.name]} onChange={e=>setSplits({...splits,[m.name]:e.target.value})}/></label>}</div>)}</fieldset>}{stage1.operation==='create_trip' && <label>建立到群組 <select value={group} onChange={e=>setGroup(e.target.value)}>{stage1.groups.map(g=><option key={g.id} value={g.id}>{g.name}{g.personal?'（僅自己）':''}</option>)}</select></label>}{stage1.operation==='create_trip' && !group && <p>請選擇建立旅程的群組。</p>}{stage1.operation==='add_expense' && <p>請選付款人與分攤者，分攤金額合計必須等於費用。</p>}<Button disabled={busy || (stage1.operation==='create_trip' && !group) || (stage1.operation==='add_expense' && (!payer || !Object.keys(splits).length || Object.values(splits).some(v=>v==='' || !Number.isFinite(Number(v)) || Number(v)<0) || Math.abs(Object.values(splits).reduce((n,v)=>n+Number(v),0)-(stage1.content.expense?.amount??0))>0.000001))} onClick={async()=>{const r=await submit(`/api/ai/connect/proposals/${proposalId}`,{hash:stage1.hash,version:stage1.version,...(group?{groupId:group}:{}),...(stage1.operation==='add_expense'?{expenseConfirmation:{payer,splits:Object.fromEntries(Object.entries(splits).map(([k,v])=>[k,Number(v)]))}}:{})});if(r) setData(r);else setRevision(v=>v+1);}}>確認並執行</Button></>}</>}
   {mode==='proposal' && data && !stage1 && <><p>請核對下列旅程、候選、時間及撤銷範圍。確認後才會寫入。</p><pre className="whitespace-pre-wrap break-all">{JSON.stringify(data,null,2)}</pre><Button disabled={busy} onClick={async()=>{const r=await submit(`/api/ai/connect/proposals/${proposalId}`);if(r) {setData(null);setError('已執行。請回旅程查看。');}}}>確認並執行</Button></>}
  </>}
 </Card></main>;
}
