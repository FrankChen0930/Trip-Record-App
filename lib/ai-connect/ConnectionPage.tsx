'use client';
import { collaborationOperations, collaborationPreset } from './shared-preset';
import CreatePreview, {type CreatePreviewData} from './CreatePreview';
import {operationLabels,modeLabels,type GrantMode} from './labels';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from '@/features/auth/hooks/useSession';
import { authFetch } from '@/lib/authFetch';
import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { supabase } from '@/lib/supabase/client';
interface ConsentData {collaborationReady:boolean;expiresInDays:number;client:string;redirect:string;operations:string[];trips:{id:string;name:string}[]}
interface Connection {mode:GrantMode;exclusions:string[];id:string;client:string;trips:string[];operations:string[];expiresAt:string;revokedAt:string|null}
export default function ConnectionPage({mode,proposalId,tripId}:{mode:'consent'|'connections'|'proposal';proposalId?:string;tripId?:string}) {
 const [data,setData]=useState<Record<string,unknown>|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [trips,setTrips]=useState<string[]>([]),[ops,setOps]=useState<string[]>([]);
 const [grantMode,setGrantMode]=useState<GrantMode>('trips'),[excluded,setExcluded]=useState<string[]>([]),[group,setGroup]=useState('');
 const [payer,setPayer]=useState(''),[splits,setSplits]=useState<Record<string,string>>({});
 const [preset,setPreset]=useState(false),[presetTrip,setPresetTrip]=useState('');
 const [editing,setEditing]=useState<string|null>(null);
 const reset=useCallback(()=>{setData(null);setTrips([]);setOps([]);setExcluded([]);setGroup('');setGrantMode('trips');setEditing(null);setPayer('');setSplits({});setError('');setPreset(false);setPresetTrip('');},[]);
 const {session,loading}=useSession(reset);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  if(!session) return;
  const abort=new AbortController();
  const operation=captureSessionOperation();
  const url=mode==='consent'?`/api/ai/connect/consent${window.location.search}`:mode==='connections'?'/api/ai/connect/connections':`/api/ai/connect/proposals/${proposalId}`;
  void authFetch(url,{signal:abort.signal},operation).then(async r=>{const body=await operation.run(()=>r.json());operation.assert();if(!r.ok || (mode==='proposal' && (body.tripId??undefined)!==tripId)) throw new Error('無法讀取授權，請確認連結與登入帳號。');if(!abort.signal.aborted) {setData(body);if(body.groups) setGroup(body.groups.find((g:{personal:boolean})=>g.personal)?.id??body.groups[0]?.id??'');}}).catch(e=>{if(!abort.signal.aborted) setError(e.message);});
  return ()=>abort.abort();
 },[session,mode,proposalId,tripId,revision]);
 async function submit(url:string,body?:unknown) {
  setBusy(true);setError('');
  try {const operation=captureSessionOperation();const r=await authFetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body??{})},operation);const result=await operation.run(()=>r.json());operation.assert();if(!r.ok) throw new Error('操作未完成，請重新讀取後再確認。');return result;}
  catch(e) {setError(e instanceof Error?e.message:'操作失敗');return null;} finally {setBusy(false);}
 }
 const stage1=mode==='proposal' && data && typeof data.operation==='string' && ['create_trip','add_flight','add_lodging','add_expense'].includes(data.operation)?data as unknown as CreatePreviewData:null;
 const consent=data as unknown as ConsentData|null;
 return <main className="mx-auto max-w-2xl p-6 space-y-5">
  <h1 className="text-2xl font-bold">{mode==='consent'?'授權 AI 連線':mode==='connections'?'AI 連線設定':'確認 AI 提案'}</h1>
  <Link href="/">返回旅行紀錄</Link> · <Link href="/settings/connections">管理連線</Link>
  {error && <p role="alert">{error}</p>}
  {loading?<p>載入中…</p>:!session?<button onClick={()=>void supabase.auth.signInWithOAuth({provider:'google',options:{redirectTo:window.location.href}})}>使用 Google 登入後繼續</button>:<>
   <p>目前帳號：{session.user.email}</p>
   {mode==='consent' && consent && <>
    <p>連線名稱：{consent.client}（由外部平台提供，請核對）</p><p className="break-all">回傳位置：{consent.redirect}</p>
    <p>選擇允許存取的旅程與操作。寫入只建立提案，仍需你在 App 確認。</p>
    {consent.collaborationReady && collaborationOperations.every(o=>consent.operations.includes(o)) && <fieldset><legend>只協作這趟旅程</legend><select aria-label="協作旅程" value={presetTrip} onChange={e=>{setPresetTrip(e.target.value);if(preset)setTrips(e.target.value?[e.target.value]:[]);}}><option value="">選擇一趟旅程</option>{consent.trips.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select><button disabled={!presetTrip || busy} onClick={()=>{const p=collaborationPreset(presetTrip);setTrips(p.tripIds);setOps(p.operations);setGrantMode(p.grantMode);setExcluded([]);setPreset(true);}}>只協作這趟旅程</button></fieldset>}
    {preset && <p>已選：{consent.trips.find(t=>t.id===trips[0])?.name}（僅此趟）。讀取：這趟旅程名稱、行程、共享航班住宿及分工；寫入：只提出既有共享項目更新，仍由你在 App 確認。無其他旅程、建立旅程、費用或私人票夾權限。</p>}
    <p>授權期限：{consent.expiresInDays} 天；可隨時撤銷。共享項目提案有效 24 小時；存取憑證每 5 分鐘更新，刷新不增加範圍。</p>
    <details onChange={()=>setPreset(false)}><summary>進階設定</summary>
    <fieldset><legend>旅程範圍（請明確選擇是否納入未來旅程）</legend>{Object.entries(modeLabels).map(([value,label])=><label className="block" key={value}><input type="radio" name="grantMode" value={value} checked={grantMode===value} onChange={()=>{setGrantMode(value as GrantMode);setTrips([]);setExcluded([]);}}/>{label}</label>)}</fieldset>
    <fieldset><legend>{grantMode==='trips'?'允許旅程':'排除旅程'}</legend>{consent.trips.map(t=><label className="block" key={t.id}><input type="checkbox" checked={(grantMode==='trips'?trips:excluded).includes(t.id)} onChange={e=>{const list=grantMode==='trips'?trips:excluded;const next=e.target.checked?[...list,t.id]:list.filter(id=>id!==t.id);if(grantMode==='trips') setTrips(next);else setExcluded(next);}}/>{t.name}</label>)}</fieldset>
    <fieldset><legend>操作</legend>{consent.operations.map(o=><label className="block" key={o}><input type="checkbox" checked={ops.includes(o)} onChange={e=>setOps(e.target.checked?[...ops,o]:ops.filter(v=>v!==o))}/>{operationLabels[o]??o}（{o}）</label>)}</fieldset>
    </details>
    <button disabled={busy||!ops.length || (preset && !trips[0])} onClick={async()=>{const r=await submit('/api/ai/connect/consent',{query:window.location.search.slice(1),tripIds:trips,operations:ops,grantMode,excludedTripIds:excluded,...(preset?{preset:'collaboration'}:{})});if(r?.redirect) window.location.assign(r.redirect);}}>同意連線</button> <Link href="/">取消</Link>
   </>}
   {mode==='connections' && data && <ul>{(data.items as Connection[]).map(c=><li className="py-3" key={c.id}><strong>{c.client}</strong><p>範圍：{modeLabels[c.mode??'trips']}</p><p>指定旅程：{c.trips.join('、')||'無'}</p><p>排除旅程：{(c.exclusions??[]).join('、')||'無'}</p><p>{c.operations.map(o=>`${operationLabels[o]??o}（${o}）`).join('、')}</p><p>到期：{c.expiresAt}</p>{c.revokedAt?<p>已撤銷</p>:<><button disabled={busy} onClick={()=>{setEditing(c.id);setTrips(c.trips);setExcluded(c.exclusions??[]);}}>調整旅程</button> <button disabled={busy} onClick={async()=>{if(await submit('/api/ai/connect/connections',{grantId:c.id})) setRevision(v=>v+1);}}>撤銷連線</button>{editing===c.id && <fieldset><legend>調整指定清單與排除清單</legend>{(data.trips as {id:string;name:string}[]).map(t=><div key={t.id}>{t.name} <label><input type="checkbox" checked={trips.includes(t.id)} onChange={e=>setTrips(e.target.checked?[...trips,t.id]:trips.filter(id=>id!==t.id))}/>指定</label> <label><input type="checkbox" checked={excluded.includes(t.id)} onChange={e=>setExcluded(e.target.checked?[...excluded,t.id]:excluded.filter(id=>id!==t.id))}/>排除</label></div>)}<button disabled={busy} onClick={async()=>{if(await submit('/api/ai/connect/connections',{grantId:c.id,tripIds:trips,excludedTripIds:excluded})) {setEditing(null);setRevision(v=>v+1);}}}>儲存範圍</button></fieldset>}</>}</li>)}</ul>}
   {stage1 && <>{stage1.result?<><p>已完成。收據：{stage1.result.authorizationId}</p><Link href={`/trip/${stage1.result.tripId}`}>前往旅程</Link></>:<><CreatePreview data={stage1}/>{stage1.operation==='add_expense' && <fieldset><legend>付款與自訂分帳</legend><label>付款人 <select value={payer} onChange={e=>setPayer(e.target.value)}><option value="">請選擇</option>{stage1.members?.map(m=><option key={m.id} value={m.name}>{m.name}</option>)}</select></label>{stage1.members?.map(m=><div key={m.id}><label><input type="checkbox" checked={Object.hasOwn(splits,m.name)} onChange={e=>setSplits(old=>{if(e.target.checked) return {...old,[m.name]:''};const next={...old};delete next[m.name];return next;})}/>{m.name}</label>{Object.hasOwn(splits,m.name) && <label>分攤金額 <input type="number" min="0" step={['KRW','JPY'].includes(stage1.content.expense?.currency??'')?'1':'0.01'} value={splits[m.name]} onChange={e=>setSplits({...splits,[m.name]:e.target.value})}/></label>}</div>)}</fieldset>}{stage1.operation==='create_trip' && <label>建立到群組 <select value={group} onChange={e=>setGroup(e.target.value)}>{stage1.groups.map(g=><option key={g.id} value={g.id}>{g.name}{g.personal?'（僅自己）':''}</option>)}</select></label>}<button disabled={busy || (stage1.operation==='create_trip' && !group) || (stage1.operation==='add_expense' && (!payer || !Object.keys(splits).length || Object.values(splits).some(v=>v==='' || !Number.isFinite(Number(v)) || Number(v)<0) || Math.abs(Object.values(splits).reduce((n,v)=>n+Number(v),0)-(stage1.content.expense?.amount??0))>0.000001))} onClick={async()=>{const r=await submit(`/api/ai/connect/proposals/${proposalId}`,{hash:stage1.hash,version:stage1.version,...(group?{groupId:group}:{}),...(stage1.operation==='add_expense'?{expenseConfirmation:{payer,splits:Object.fromEntries(Object.entries(splits).map(([k,v])=>[k,Number(v)]))}}:{})});if(r) setData(r);else setRevision(v=>v+1);}}>確認並執行</button></>}</>}
   {mode==='proposal' && data && !stage1 && <><p>請核對下列旅程、候選、時間及撤銷範圍。確認後才會寫入。</p><pre className="whitespace-pre-wrap break-all">{JSON.stringify(data,null,2)}</pre><button disabled={busy} onClick={async()=>{const r=await submit(`/api/ai/connect/proposals/${proposalId}`);if(r) {setData(null);setError('已執行。請回旅程查看。');}}}>確認並執行</button></>}
  </>}
 </main>;
}
