'use client';
import { useState } from 'react';
import { Button, Card } from '@/components/ui';
import { captureSessionOperation, isSessionChangedError, type SessionOperation } from '@/features/auth/sessionBoundary';
import { matesApi } from './api';
import { parsePaste, pasteValue, promptFor, statuses, type PasteLine, type Snapshot } from './model';
interface Preview {lines:PasteLine[];choices:string[];requests:string[];operation:SessionOperation;done:number[]}
export default function PasteResults({tripId,data,refresh}:{tripId:string;data:Snapshot;refresh:()=>Promise<unknown>}) {
 const [text,setText]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 function parse() {
  setError('');setNotice('');
  try {const lines=parsePaste(text,data.items);setPreview({lines,choices:lines.map(l=>l.candidates.length===1?l.candidates[0].id:''),requests:lines.map(()=>crypto.randomUUID()),operation:captureSessionOperation(),done:[]});}
  catch(e) {setError((e as Error).message);}
 }
 const chosen=preview?.lines.map((l,n)=>l.candidates.find(i=>i.id===preview.choices[n]));
 const duplicate=chosen?.some((item,n)=>item && chosen.findIndex(i=>i?.id===item.id)!==n);
 async function confirm() {
  if(!preview || !chosen?.every(Boolean) || duplicate) return;
  setBusy(true);setError('');
  try {
   // Each line is its own transaction. Successful lines are retained as receipts on retry.
   for(let n=0;n<preview.lines.length;n++) {
    if(preview.done.includes(n))continue;
    const item=chosen[n]!;
    await preview.operation.run(()=>matesApi.write(tripId,item.id,item.version,preview.requests[n],'paste',pasteValue(preview.lines[n],item,data.me),preview.operation));
    preview.done.push(n);
   }
   await preview.operation.run(refresh);setPreview(null);setText('');setNotice('已確認整理結果，可在變更紀錄復原。');
  }catch(e) {if(!isSessionChangedError(e)) {setError(`${(e as Error).message} 已成功 ${preview.done.length} 行。若有版本衝突，請取消後重新比對。`);await preview.operation.run(refresh).catch(()=>{});}}
  finally {if(!preview.operation.signal.aborted)setBusy(false);}
 }
 return <Card>
  <h3>貼上 AI 整理結果</h3>
  <p className="mates-muted">提示詞只含本趟共享項目名稱與狀態，不含個人資料或私人訂單。回傳文字由你逐項確認。</p>
  <Button variant="secondary" onClick={async()=>{try{await navigator.clipboard.writeText(promptFor(data.items));setNotice('已複製提示詞。');}catch{setError('無法複製，請允許剪貼簿存取。');}}}>複製短提示詞</Button>
  {!preview ? <><label>整理結果<textarea value={text} maxLength={6000} placeholder="住宿｜原飯店名稱｜已預訂｜我負責" onChange={e=>setText(e.target.value)} /></label><Button onClick={parse}>比對並預覽差異</Button></> : <>
   {preview.lines.map((line,n)=>{
    const item=chosen?.[n];const next=item?pasteValue(line,item,data.me):null;
    return <div className="mates-diff" key={n}>
     <h4>{line.name}</h4>
     {!line.candidates.length?<p role="alert">目前旅程找不到原項目，請取消並核對名稱。</p>:<label>選擇原項目{line.candidates.length>1?'（同名，必須選擇）':''}<select disabled={busy || preview.done.length>0} value={preview.choices[n]} onChange={e=>setPreview({...preview,choices:preview.choices.map((v,i)=>i===n?e.target.value:v)})}><option value="">請選擇</option>{line.candidates.map((i,index)=><option key={i.id} value={i.id}>{i.summary.name} · {i.summary.check_in??i.summary.dep_local} · {i.summary.address??`${i.summary.dep_airport} → ${i.summary.arr_airport}`} · 第 {index+1} 筆</option>)}</select></label>}
     {item && next && <><p>狀態：{statuses[item.status]} → {statuses[next.status]}</p><p>負責人：{data.participants.find(p=>p.id===item.assignee)?.nickname??'待指派'} → {data.participants.find(p=>p.id===next.assignee)?.nickname??'待指派'}</p><p className="mates-muted">確認版本 {item.version}{preview.done.includes(n)?' · 已套用':''}</p></>}
    </div>;
   })}
   {duplicate && <p role="alert">同一項目出現多次，請取消後每項保留一行。</p>}
   <div className="mates-actions"><Button disabled={busy || !chosen?.every(Boolean) || duplicate} onClick={()=>void confirm()}>{busy?'確認中…':'本人確認套用'}</Button><Button disabled={busy} variant="secondary" onClick={()=>{setPreview(null);setError('');}}>取消</Button></div>
  </>}
  {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
 </Card>;
}
