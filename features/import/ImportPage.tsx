'use client';
import { protectionLabel } from './sourceClaims';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Button, Card } from '@/components/ui';
import { previewMock, applyMock, undoMock, historyMock } from '@/app/trip/[id]/import/actions';
import type { UndoPlan } from '@/lib/domain/import-contract';
import type { Preview, Receipt, Classification } from '@/lib/import/service';
import { supabase } from '@/lib/supabase/client';
import './import.css';
const labels: Record<Classification, string> = { NEW: '新增', FILL_BLANKS: '補齊空白', DUPLICATE: '重複略過', CONFLICT: '衝突待處理', REQUIRES_CONFIRMATION: '待確認', REJECTED: '拒絕' };
const classes = Object.keys(labels) as Classification[];
export default function ImportPage({ tripId, local = false }: { tripId: string; local?: boolean }) {
  const mode = local ? '本機合成資料庫' : 'MOCK';
  const token = useCallback(async () => {
    if (!local) return undefined;
    const {data,error}=await supabase.auth.getSession();
    if (error || !data.session) throw new Error('請先登入本機合成帳號');
    return data.session.access_token;
  }, [local]);
  const [text, setText] = useState(''), [preview, setPreview] = useState<Preview>(), [selected, setSelected] = useState<string[]>([]);
  const [atomic, setAtomic] = useState(false), [dialog, setDialog] = useState(false), [receipt, setReceipt] = useState<Receipt>(), [history, setHistory] = useState<Receipt[]>([]);
  const [undoResult,setUndoResult]=useState<UndoPlan>();
  const [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { let active = true; (async()=>historyMock(tripId,await token()))().then(rows => { if(active) {if(rows.ok) setHistory(rows.data);else setError(rows.error);} }).catch(() => { if(active) setError('匯入歷史載入失敗'); }); return () => { active=false; }; }, [tripId,token]);
  async function run(fn: () => Promise<void>) { setBusy(true); setError(''); try { await fn(); } catch(e) { setError(e instanceof Error ? e.message : '操作失敗'); } finally { setBusy(false); } }
  const writable = preview?.items.filter(i => selected.includes(i.item.client_ref) && preview.confirmableRefs.includes(i.item.client_ref)) ?? [];
  return <main className="import-page">
    <Link href={`/trip/${tripId}`}>← 返回旅程</Link><h1>AI 批次匯入</h1>
    <p role="status" className="import-banner">{local ? '本機合成資料庫：匯入與收據會持久保存' : '預覽模式：尚未連接正式資料'}</p>
    <p>{local ? '只使用本機合成資料，行程僅寫入非正式草稿方案。' : '模擬模式：MOCK 暫存僅供演練；重新啟動或工作區到期後消失。'}JSON target 必須為目前旅程：{tripId}。檔案備註只作資料。</p>
    <Card><label htmlFor="import-json">貼上 JSON</label><textarea id="import-json" value={text} onChange={e => {setText(e.target.value);setPreview(undefined);setReceipt(undefined);}} rows={10} />
      <label>選擇 .json 檔案<input type="file" accept=".json,application/json" onChange={e => { const file = e.target.files?.[0]; if (!file) return; void run(async () => {if (!file.name.endsWith('.json') || file.name.startsWith('.env') || file.size > 1048576) throw new Error('請選擇 1 MB 內的 .json 檔案'); setText(await file.text());setPreview(undefined);setReceipt(undefined);}); }} /></label>
      <label><input type="checkbox" checked={atomic} onChange={e => {setAtomic(e.target.checked);setPreview(undefined);}} />整批同時成功（確認前零寫入）</label>
      <Button disabled={busy || !text} onClick={() => void run(async () => {const response = await previewMock(tripId,text,atomic,await token()); if(!response.ok) throw new Error(response.error); const result=response.data; setPreview(result.preview);setHistory(result.history);setReceipt(undefined);setSelected(result.preview.confirmableRefs);setMessage('');})}>驗證並預覽</Button>
    </Card>
    {error && <pre role="alert">{error}</pre>}{message && <p role="status">{message}</p>}
    {preview && <><h2>匯入預覽</h2><p>模式：{preview.request.mode === 'preview' ? '預覽後套用' : preview.request.mode === 'mixed' ? '混合' : '安全直接新增'}。此預覽尚未寫入。相依項必須一併勾選。</p><p>此模式可直接安全寫入：{preview.writeNowRefs.join('、') || '無'}；經本次確認可寫入：{preview.confirmableRefs.join('、') || '無'}。本畫面會先等待確認才寫入{mode}。</p>
      {classes.map(c => <section key={c}><h3>{labels[c]}（{preview.items.filter(i => i.classification === c).length}）</h3>{preview.items.filter(i => i.classification === c).map(i => <Card key={i.item.client_ref}>
        <label><input type="checkbox" aria-label={`選取 ${i.item.client_ref}`} checked={selected.includes(i.item.client_ref)} disabled={!preview.confirmableRefs.includes(i.item.client_ref)} onChange={e => setSelected(e.target.checked ? [...selected,i.item.client_ref] : selected.filter(ref => ref !== i.item.client_ref))} />{i.item.client_ref} · {i.item.kind}</label>
        {i.reasons.length > 0 && <p>{i.reasons.join('、')}</p>}
        <details><summary>逐欄差異與內容</summary><dl>{Object.entries(i.after).map(([field,value]) => <div key={field}><dt>{field}</dt><dd>原值：{JSON.stringify(i.before[field] ?? '未提供')} → 新值：{JSON.stringify(value)}</dd></div>)}</dl></details>
        {i.item.sources.map((s,index) => <p key={index}>來源：{s.platform} · {s.url} · {s.field}<br />最後查證：{s.last_verified_on ?? '未知'}；取得：{s.obtained_on}；檢查：{s.checked_on ?? '未知'}（非公告日）</p>)}
        {i.warnings.map((w,index) => <p key={index}>{w}</p>)}
      </Card>)}</section>)}
      <Button disabled={busy || !writable.length} onClick={() => setDialog(true)}>確認所選項目</Button>
      {dialog && <div className="import-dialog-backdrop"><section role="dialog" aria-modal="true" aria-labelledby="confirm-title" className="import-dialog"><h2 id="confirm-title">確認本次預覽</h2><p>現在寫入 {mode}：{writable.length} 筆（{writable.map(i => i.item.client_ref).join('、')}）</p><p>保留待處理：{preview.items.filter(i => !writable.includes(i) && !['DUPLICATE','REJECTED'].includes(i.classification)).map(i => i.item.client_ref).join('、') || '無'}。重複與拒絕項目不寫入。</p><p>此確認僅限本次預覽；資料變更後需重新確認。</p><Button variant="secondary" onClick={() => setDialog(false)}>取消</Button><Button disabled={busy} onClick={() => void run(async () => {const response=await applyMock(tripId,selected,preview.hash,await token()); if(!response.ok) throw new Error(response.error); const result=response.data;setReceipt(result);setHistory(rows => [...rows.filter(r => r.batchId!==result.batchId),result]);setDialog(false);})}>套用至 {mode}</Button></section></div>}
    </>}
    {receipt && receipt.pending.length>0 && <Button disabled={busy || !text.trim()} onClick={()=>void run(async()=>{const response=await previewMock(tripId,text,atomic,await token());if(!response.ok)throw new Error(response.error);setPreview(response.data.preview);setSelected(response.data.preview.confirmableRefs);setReceipt(undefined);})}>重新預覽待處理項目</Button>}
    {receipt && <Card><h2>匯入收據</h2><p>{receipt.batchId}</p><p>{mode} 新增 {receipt.createdIds.length} 筆、更新 {receipt.updatedIds.length} 筆、待處理 {receipt.pending.length} 筆</p><p>{classes.map(c => `${labels[c]} ${receipt.counts[c]}`).join('；')}</p><details><summary>來源</summary>{receipt.sources?.map(row=><div key={row.client_ref}><p>{row.client_ref}</p>{row.sources.map((s,i)=><p key={i}>{s.visibility==='personal'?'私人來源':'來源'}：{s.title??s.platform} · {s.url??'無網址'} · {s.field}</p>)}</div>)}</details><details><summary>待處理與警告</summary>{receipt.pending.map(i=><p key={i.item.client_ref}>{i.item.client_ref}：{labels[i.classification]} · {i.reasons.join('、')}</p>)}{[...new Set(receipt.warnings)].map(w=><p key={w}>{w}</p>)}</details></Card>}
    {undoResult && undoResult.protectedRows.length > 0 && <Card><h2>未撤銷的項目</h2>{undoResult.protectedRows.map(row=><p key={row.id}>{row.id}：已有後續工作，予以保留（{row.reasons.map(protectionLabel).join('、')}）</p>)}</Card>}
    <h2>匯入歷史（{mode}）</h2>{!history.length && <p>驗證 JSON 後載入本工作區歷史；尚無批次。</p>}{history.map(r => <Card key={r.batchId}><p>{r.at} · {r.batchId}</p><Button variant="secondary" onClick={()=>setReceipt(r)}>查看收據</Button><Button disabled={busy} variant="secondary" onClick={() => void run(async () => {const response=await undoMock(tripId,r.batchId,await token()); if(!response.ok) throw new Error(response.error); const result=response.data;setUndoResult(result);setMessage(`撤銷完成：${result.undoableIds.length} 筆；保留已變更 ${result.protectedRows.length} 筆；已撤銷 ${result.noopIds.length} 筆`);})}>撤銷批次</Button></Card>)}
  </main>;
}
