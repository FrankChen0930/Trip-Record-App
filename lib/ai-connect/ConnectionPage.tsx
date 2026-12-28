'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from '@/features/auth/hooks/useSession';
import { authFetch } from '@/lib/authFetch';
import { captureSessionOperation } from '@/features/auth/sessionBoundary';
import { supabase } from '@/lib/supabase/client';
interface ConsentData {client:string;redirect:string;operations:string[];trips:{id:string;name:string}[]}
interface Connection {id:string;client:string;trips:string[];operations:string[];expiresAt:string;revokedAt:string|null}
export default function ConnectionPage({mode,proposalId,tripId}:{mode:'consent'|'connections'|'proposal';proposalId?:string;tripId?:string}) {
 const [data,setData]=useState<Record<string,unknown>|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [trips,setTrips]=useState<string[]>([]),[ops,setOps]=useState<string[]>([]);
 const reset=useCallback(()=>{setData(null);setTrips([]);setOps([]);setError('');},[]);
 const {session,loading}=useSession(reset);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  if(!session) return;
  const abort=new AbortController();
  const operation=captureSessionOperation();
  const url=mode==='consent'?`/api/ai/connect/consent${window.location.search}`:mode==='connections'?'/api/ai/connect/connections':`/api/ai/connect/proposals/${proposalId}`;
  void authFetch(url,{signal:abort.signal},operation).then(async r=>{const body=await operation.run(()=>r.json());operation.assert();if(!r.ok || (mode==='proposal' && body.tripId!==tripId)) throw new Error('無法讀取授權，請確認連結與登入帳號。');if(!abort.signal.aborted) setData(body);}).catch(e=>{if(!abort.signal.aborted) setError(e.message);});
  return ()=>abort.abort();
 },[session,mode,proposalId,tripId,revision]);
 async function submit(url:string,body?:unknown) {
  setBusy(true);setError('');
  try {const operation=captureSessionOperation();const r=await authFetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body??{})},operation);const result=await operation.run(()=>r.json());operation.assert();if(!r.ok) throw new Error('操作未完成，請重新讀取後再確認。');return result;}
  catch(e) {setError(e instanceof Error?e.message:'操作失敗');return null;} finally {setBusy(false);}
 }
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
    <fieldset><legend>旅程</legend>{consent.trips.map(t=><label className="block" key={t.id}><input type="checkbox" checked={trips.includes(t.id)} onChange={e=>setTrips(e.target.checked?[...trips,t.id]:trips.filter(id=>id!==t.id))}/>{t.name}</label>)}</fieldset>
    <fieldset><legend>操作</legend>{consent.operations.map(o=><label className="block" key={o}><input type="checkbox" checked={ops.includes(o)} onChange={e=>setOps(e.target.checked?[...ops,o]:ops.filter(v=>v!==o))}/>{o}</label>)}</fieldset>
    <button disabled={busy||!trips.length||!ops.length} onClick={async()=>{const r=await submit('/api/ai/connect/consent',{query:window.location.search.slice(1),tripIds:trips,operations:ops});if(r?.redirect) window.location.assign(r.redirect);}}>同意連線</button> <Link href="/">取消</Link>
   </>}
   {mode==='connections' && data && <ul>{(data.items as Connection[]).map(c=><li className="py-3" key={c.id}><strong>{c.client}</strong><p>{c.operations.join('、')}</p><p>到期：{c.expiresAt}</p>{c.revokedAt?<p>已撤銷</p>:<button disabled={busy} onClick={async()=>{if(await submit('/api/ai/connect/connections',{grantId:c.id})) setRevision(v=>v+1);}}>撤銷連線</button>}</li>)}</ul>}
   {mode==='proposal' && data && <><p>請核對下列旅程、候選、時間及撤銷範圍。確認後才會寫入。</p><pre className="whitespace-pre-wrap break-all">{JSON.stringify(data,null,2)}</pre><button disabled={busy} onClick={async()=>{const r=await submit(`/api/ai/connect/proposals/${proposalId}`);if(r) {setData(null);setError('已執行。請回旅程查看。');}}}>確認並執行</button></>}
  </>}
 </main>;
}
