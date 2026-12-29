'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {useSession} from '@/features/auth/hooks/useSession';
import {captureSessionOperation} from '@/features/auth/sessionBoundary';
import {Button,Card} from '@/components/ui';
import {matesApi,type SharedProposal} from './api';
import {statuses,summaryLabels} from './model';
export default function ProposalPage({tripId,proposalId}:{tripId:string;proposalId:string}) {
 const {session}=useSession();
 if(!session)return <main className="p-6"><p>請使用提出提案的帳號登入 App 後再開啟此連結。</p><Link href="/login">登入</Link></main>;
 return <Preview key={session.user.id+tripId+proposalId} tripId={tripId} proposalId={proposalId}/>;
}
function Preview({tripId,proposalId}:{tripId:string;proposalId:string}) {
 const [data,setData]=useState<SharedProposal|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [op]=useState(captureSessionOperation);
 useEffect(()=>{let active=true;void matesApi.proposal(tripId,proposalId,'read',op).then(r=>{if(active)setData(r);}).catch(e=>{if(active && !op.signal.aborted)setError(e.message);});return ()=>{active=false;};},[tripId,proposalId,op]);
 const person=(id:string|null)=>data?.participants.find(p=>p.id===id)?.nickname??'待指派';
 async function act(action:'confirm'|'cancel') {
  setBusy(true);setError('');
  try {setData(await matesApi.proposal(tripId,proposalId,action,op));}
  catch(e) {if(!op.signal.aborted)setError((e as Error).message);}
  finally {if(!op.signal.aborted)setBusy(false);}
 }
 return <main className="mates mx-auto max-w-2xl p-6"><h1>確認 AI 共享項目提案</h1><Link href={`/trip/${tripId}`}>返回旅程</Link>{error && <p role="alert">{error}</p>}{data && <Card><h2>{data.before.summary.name}</h2><p>版本 {data.before.version}；有效至 {new Date(data.expiresAt).toLocaleString('zh-TW')}</p><p>僅本趟旅伴可見。確認後留下 AI 來源紀錄，可在旅程變更紀錄復原。</p><dl><dt>預訂狀態</dt><dd>{statuses[data.before.status]} → {statuses[data.value.status]}</dd><dt>負責人</dt><dd>{person(data.before.assignee)} → {person(data.value.assignee)}</dd>{Object.entries(data.value.summary).filter(([k,v])=>v!==data.before.summary[k]).map(([k,v])=><div key={k}><dt>{summaryLabels[k]}</dt><dd>{data.before.summary[k]||'未填'} → {v||'未填'}</dd></div>)}</dl>{data.status==='pending'?<div className="mates-actions"><Button disabled={busy} onClick={()=>void act('confirm')}>確認更新既有項目</Button><Button disabled={busy} variant="secondary" onClick={()=>void act('cancel')}>取消提案</Button></div>:<p role="status">{data.status==='applied'?'已執行，可回旅程查看或復原。':'已取消，共享項目未變更。'}</p>}</Card>}</main>;
}
