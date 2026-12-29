'use client';
import { useState } from 'react';
import { Button, Input, Notice } from '@/components/ui';
import { captureSessionOperation, isSessionChangedError } from '@/features/auth/sessionBoundary';
import type { SessionOperation } from '@/features/auth/sessionBoundary';
import { validateSummary, statuses, type ItemValue, type Kind } from './model';
const lodgingFields=[['name','住宿名稱','text'],['address','地址','text'],['description','公開介紹','text'],['check_in','入住日期','date'],['check_out','退房日期','date'],['map_url','地圖連結（公開 Google Maps search/place）','url'],['website_url','網站介紹（HTTPS 首頁）','url']];
const flightFields=[['name','顯示名稱','text'],['flight_no','航班號','text'],['dep_airport','出發機場','text'],['dep_terminal','出發航廈','text'],['dep_local','出發當地日期時間','datetime-local'],['dep_tz','出發時區（例如 Asia/Taipei）','text'],['arr_airport','抵達機場','text'],['arr_terminal','抵達航廈','text'],['arr_local','抵達當地日期時間','datetime-local'],['arr_tz','抵達時區（例如 Asia/Seoul）','text']];
export default function SummaryForm({initial,onSave,onCancel,sharing=false}:{initial:ItemValue;onSave:(value:ItemValue,op:SessionOperation,request:string)=>Promise<unknown>;onCancel:()=>void;sharing?:boolean}) {
 const [value,setValue]=useState(initial),[review,setReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [context]=useState(()=>({operation:captureSessionOperation(),request:crypto.randomUUID()}));
 const fields=value.kind==='flight'?flightFields:lodgingFields;
 async function save() {
  setBusy(true);setError('');
  try {await context.operation.run(()=>onSave(value,context.operation,context.request));}
  catch(e) {if(!isSessionChangedError(e))setError(e instanceof Error?e.message:'無法儲存。');}
  finally {if(!context.operation.signal.aborted)setBusy(false);}
 }
 return <div className="mates">
  <Notice>僅本趟正式旅伴可見，所有旅伴都可編輯。請只填公開行程資訊；不要填信箱、電話、護照、訂位代碼、QR、私人訂單或付款資料。</Notice>
  {sharing && <p>原私人票夾會保留。分享後先標示「待確認」，不推定已預訂或付款。</p>}
  {!review ? <form onSubmit={e=>{e.preventDefault();try {setValue({...value,summary:validateSummary(value.kind,value.summary)});setError('');setReview(true);} catch(e) {setError(e instanceof Error?e.message:'請檢查摘要。');}}}>
   <div className="mates-fields">{fields.map(([key,label,type])=><label key={key}>{label}<Input type={type} maxLength={key==='name'?100:300} required={['name','flight_no','dep_airport','arr_airport','dep_local','arr_local','dep_tz','arr_tz','check_in','check_out'].includes(key)} value={value.summary[key]??''} onChange={e=>setValue({...value,summary:{...value.summary,[key]:e.target.value}})} /></label>)}</div>
   {!sharing && <label>預訂狀態<select value={value.status} onChange={e=>setValue({...value,status:e.target.value as ItemValue['status']})}>{Object.entries(statuses).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
   <div className="mates-actions"><Button type="submit">預覽共享摘要</Button><Button type="button" variant="secondary" onClick={onCancel}>取消</Button></div>
  </form> : <>
   <h3>確認{sharing?'分享':'儲存'}摘要</h3>
   <dl>{fields.filter(([k])=>value.summary[k]).map(([k,label])=><div key={k}><dt>{label}</dt><dd>{value.summary[k]}</dd></div>)}</dl>
   <p>狀態：{statuses[value.status]}</p>
   <p>上述連結將對所有本趟旅伴公開，請核對為公開頁面。</p>
   <div className="mates-actions"><Button disabled={busy} onClick={()=>void save()}>{busy?'儲存中…':sharing?'確認分享行程摘要':'確認儲存'}</Button><Button variant="secondary" disabled={busy} onClick={()=>setReview(false)}>返回修改</Button><Button variant="ghost" disabled={busy} onClick={onCancel}>取消</Button></div>
  </>}
  {error && <p role="alert">{error}</p>}
 </div>;
}
export const emptyValue=(kind:Kind):ItemValue=>({kind,summary:kind==='flight'?{name:'',dep_tz:'Asia/Taipei',arr_tz:'Asia/Seoul'}:{name:''},status:'pending',assignee:null});
