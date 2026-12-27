'use client';
import { candidatePrompt, repairPrompt } from '@/lib/import/ai-format';
import { aiSample } from '@/lib/import/ai-sample';
import { candidateCategories } from '@/features/plan/pretrip';
import { currencyExponents } from '@/lib/domain/money';
import type { CandidateDraft } from '@/lib/import/ai-candidates';
import { protectionLabel } from './sourceClaims';
import { isReceiptUnselected } from './receipt';
import { previewSelection, toggleSelection } from './selection';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Button, Card, Badge, Disclosure, Notice, PageHead } from '@/components/ui';
import { Check, Copy, FileJson, Upload, Undo2 } from 'lucide-react';
import Modal from '@/components/Modal';
import { PlaceArt } from '@/components/scene/PlaceArt';
import { placeFor } from '@/lib/scene';
import { previewMock, applyMock, undoMock, historyMock } from '@/app/trip/[id]/import/actions';
import type { UndoPlan } from '@/lib/domain/import-contract';
import type { Preview, PreviewItem, Receipt, Classification } from '@/lib/import/service';
import { supabase } from '@/lib/supabase/client';
import './import.css';
const labels: Record<Classification, string> = { NEW: '新增', FILL_BLANKS: '補齊空白', DUPLICATE: '重複略過', CONFLICT: '衝突待處理', REQUIRES_CONFIRMATION: '待確認', REJECTED: '拒絕' };
const classes = Object.keys(labels) as Classification[];
const kindLabels: Record<string, string> = {
  place: '地點', candidate: '候選地點', favorite: '收藏地點', note: '筆記',
  checklist: '核取清單', guide: '旅遊指南', itinerary: '行程', trip: '旅程',
  flight: '航班', lodging: '住宿', transport: '交通', reservation: '預訂',
  estimate: '預估費用', budget: '預算', settings: '設定', preferences: '個人偏好',
};
const fieldLabels: Record<string, string> = {
  name_zh: '中文名稱', name_local: '當地名稱', name_en: '英文名稱', title: '標題',
  text: '內容', content: '內容', address: '地址', category: '類別', tags: '標籤',
  opening_hours: '營業時間', map_ids: '地圖識別', official_branch_id: '分店識別',
  day: '天數', start_time: '開始時間', end_time: '結束時間', location: '地點',
  note: '備註', url: '連結', place_ref: '關聯地點', item_ref: '關聯項目',
  list_ids: '收藏清單', plan_id: '行程方案', participants: '參與旅伴',
  member_id: '成員', intent: '安排方式', description: '說明',
};
const reasonLabels: Record<string, string> = {
  preview_confirmation_required: '確認後才會匯入', atomic_dependency_blocked: '等待相依項目一併確認',
  ambiguous_identity: '找到多個相似地點，請先核對', possible_duplicate_only: '可能已經有相同地點',
  conflicting_place_identity: '地點識別資料不一致', shared_place_write_required: '需要共用地點的編輯權限',
  sensitive_field_refused: '含有受保護的欄位', personal_scope_required: '需要個人資料權限',
  personal_target_required: '需匯入個人範圍', trip_target_required: '需指定旅程',
};
function reasonLabel(code: string) {
  if (code.startsWith('existing_value:')) return '已有不同內容，請先核對';
  if (code.startsWith('protected:')) return '原有資料受到保護';
  if (code.startsWith('unauthorized_nested_target:')) return '沒有關聯資料的使用權限';
  return reasonLabels[code] ?? '需要確認';
}
function itemTitle(item: PreviewItem['item']) {
  return String(item.payload.name_zh || item.payload.title || item.payload.text || item.client_ref);
}
function displayValue(value: unknown): string {
  if (value == null || value === '') return '未提供';
  if (typeof value === 'object' && 'value' in value) return displayValue(value.value);
  return typeof value === 'string' ? value : JSON.stringify(value);
}
function friendlyError(error: string) {
  if (/Idempotency content conflict/.test(error)) return '同一批次已有不同內容，請建立新版本並重新預覽。';
  if (/Select dependency/.test(error)) return '請勾選需要的相依項目，不會自動補選。';
  if (/Preview invalidated|VERSION_CONFLICT/.test(error)) return '資料已變更，請返回並重新預覽後再確認。';
  if (/Permission denied|FORBIDDEN/.test(error)) return '目前沒有操作權限，請確認登入與旅程權限。';
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(error)) return '未收到操作結果，請先查看匯入歷史，確認是否成功後再重試。';
  if (/unknown_field|invalid_|expected_|_required|size_limit|row_limit/.test(error)) return '格式不符，請檢查欄位與允許值；可複製修正提示後重新整理。';
  if (!/[\u3400-\u9fff]/.test(error)) return '操作未完成，請確認登入與資料後重新預覽。';
  return error;
}
function costLabel(value: unknown) {
  if (!value || typeof value !== 'object' || !('currency' in value) || !('amount_minor' in value)) return '費用待查';
  const currency = String(value.currency), exponent = currencyExponents[currency as keyof typeof currencyExponents] ?? 0;
  const digits = String(value.amount_minor).padStart(exponent + 1, '0');
  const whole = exponent ? digits.slice(0, -exponent) : digits;
  return `預估 ${currency} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${exponent ? `.${digits.slice(-exponent)}` : ''}`;
}
function ImportItemDetails({ row }: { row: PreviewItem }) {
  const [active, setActive] = useState<'differences' | 'sources' | 'technical' | null>(null);
  const id = useId();
  const tabs = [
    { key: 'differences' as const, label: '逐欄差異', name: '逐欄差異與內容' },
    ...(row.item.sources.length ? [{ key: 'sources' as const, label: `來源紀錄 ${row.item.sources.length}`, name: `來源紀錄 ${row.item.sources.length}` }] : []),
    { key: 'technical' as const, label: '技術資料', name: '技術資料' },
  ];
  return (
    <div className="import-item-details">
      <div className="import-detail-toggles">
        {tabs.map(tab => (
          <button
            key={tab.key}
            type="button"
            className="ui-chip"
            aria-label={tab.name}
            aria-expanded={active === tab.key}
            aria-controls={`${id}-${tab.key}`}
            onClick={() => setActive(active === tab.key ? null : tab.key)}>
            {tab.label}
          </button>
        ))}
      </div>
      <div id={`${id}-differences`} hidden={active !== 'differences'}>
        <dl className="import-differences">
          {Object.entries(row.after).map(([field, value]) => (
            <div key={field}>
              <dt>{fieldLabels[field] ?? '其他欄位'}</dt>
              <dd>
                <span>原本：{displayValue(row.before[field])}</span>
                <span aria-hidden="true">→</span>
                <strong>匯入後：{displayValue(value)}</strong>
              </dd>
            </div>
          ))}
        </dl>
      </div>
      {row.item.sources.length > 0 && (
        <div id={`${id}-sources`} hidden={active !== 'sources'}>
          {row.item.sources.map((source, index) => (
            <div className="import-source" key={index}>
              <strong>{source.title ?? source.platform}</strong>
              <p>{source.url}</p>
              <p>{source.description}</p>
              <small>查證狀態：{source.status === 'verified' ? '已查證' : '待查'}；最後查證：{source.last_verified_on ?? '未知'}；貼入／取得：{source.obtained_on}；檢查：{source.checked_on ?? '未知'}（非公告日）</small>
            </div>
          ))}
        </div>
      )}
      <div id={`${id}-technical`} hidden={active !== 'technical'}>
        <p>{row.item.client_ref} · {row.item.kind}</p>
        <pre>{JSON.stringify({ reasons: row.reasons, warnings: row.warnings, fields: Object.keys(row.after) }, null, 2)}</pre>
      </div>
    </div>
  );
}

export default function ImportPage({ tripId, local = false }: { tripId: string; local?: boolean }) {
  const [identity, setIdentity] = useState('loading');
  useEffect(() => {
    let active = true, receivedAuthEvent = false;
    void supabase.auth.getSession().then(({ data }) => { if (active && !receivedAuthEvent) setIdentity(data.session?.user.id ?? 'signed-out'); });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      receivedAuthEvent = true;
      if (active) setIdentity(session?.user.id ?? 'signed-out');
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []);
  if (identity === 'loading') return <main className="ui-page"><Notice role="status">正在確認登入狀態…</Notice></main>;
  return <ImportWorkspace key={`${tripId}:${identity}`} tripId={tripId} local={local} identity={identity} />;
}
function ImportWorkspace({ tripId, local, identity }: { tripId: string; local: boolean; identity: string }) {
  const [entry, setEntry] = useState<'advanced' | 'conversation'>('advanced');
  const [reply, setReply] = useState('');
  const draft = useRef<CandidateDraft | undefined>(undefined);
  const replyVersion = useRef(0);
  const running = useRef(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const [copyFallback, setCopyFallback] = useState('');
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setMessage('已複製，請貼到 AI 對話；完成後把回覆貼回這裡'); }
    catch { setCopyFallback(value); setMessage('無法複製，請在下方文字框手動選取並複製'); }
  }
  function editReply(value: string) {
    setReply(value); draft.current = undefined; replyVersion.current += 1;
    setPreview(undefined); setSelected([]); setReceipt(undefined); setDialog(false);
    setMessage('草稿已更新，需重新預覽；確認後才寫入');
  }
  const [filter, setFilter] = useState<Classification | 'all'>('all');
  const [fileName, setFileName] = useState('');
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const mode = local ? '本機合成資料庫' : 'MOCK';
  const token = useCallback(async () => {
    if (!local) return undefined;
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session) throw new Error('請先登入本機合成帳號');
    if (data.session.user.id !== identity) throw new Error('登入帳號已變更，請重新預覽');
    return data.session.access_token;
  }, [identity, local]);
  const [text, setText] = useState(''), [preview, setPreview] = useState<Preview>(), [selected, setSelected] = useState<string[]>([]);
  const [atomic, setAtomic] = useState(false), [dialog, setDialog] = useState(false), [receipt, setReceipt] = useState<Receipt>(), [history, setHistory] = useState<Receipt[]>([]);
  const [undoResult, setUndoResult] = useState<UndoPlan>();
  const [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const confirmationKey = useId();
  function openConfirmation() {
    if (window.history.state?.importConfirm !== confirmationKey) window.history.pushState({ ...window.history.state, importConfirm: confirmationKey }, '');
    setDialog(true);
  }
  function closeConfirmation() {
    setDialog(false);
    if (window.history.state?.importConfirm === confirmationKey) window.history.back();
  }
  useEffect(() => {
    if (!dialog) return;
    const back = () => setDialog(false);
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [dialog]);
  useEffect(() => () => {
    if (window.history.state?.importConfirm === confirmationKey) {
      const state = { ...window.history.state };
      delete state.importConfirm;
      window.history.replaceState(state, '');
    }
  }, [confirmationKey]);

  useEffect(() => {
    let active = true;
    (async () => historyMock(tripId, await token()))()
      .then(rows => {
        if (active) {
          if (rows.ok) setHistory(rows.data);
          else setError(rows.error);
        }
      })
      .catch(() => { if (active) setError('匯入歷史載入失敗'); });
    return () => { active = false; };
  }, [tripId, token]);

  useEffect(() => {
    if (!preview || receipt) return;
    const frame = requestAnimationFrame(() => {
      previewHeading.current?.focus({ preventScroll: true });
      previewHeading.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [preview, receipt]);

  async function run(fn: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失敗');
      if (entry === 'conversation' && e instanceof Error && /Preview invalidated|VERSION_CONFLICT/.test(e.message)) {
        setPreview(undefined); setSelected([]);
      }
      if (dialog) closeConfirmation();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  const writable = preview?.items.filter(i => selected.includes(i.item.client_ref) && preview.confirmableRefs.includes(i.item.client_ref)) ?? [];
  function chooseFile(file?: File) {
    if (!file) return;
    void run(async () => {
      if (!file.name.endsWith('.json') || file.name.startsWith('.env') || file.size > 1048576) {
        throw new Error('請選擇 1 MB 內的 .json 檔案');
      }
      setEntry('advanced');
      setText(await file.text());
      setFileName(file.name);
      setPreview(undefined);
      setReceipt(undefined);
    });
  }
  function receiptMatchesText(row: Receipt) {
    try {
      const request = JSON.parse(text);
      return request.request_id === row.requestId && request.target?.type === 'trip' && request.target.id === tripId;
    } catch { return false; }
  }
  const step = receipt ? 3 : dialog ? 2 : preview ? 1 : 0;
  const unselected = receipt?.pending.filter(isReceiptUnselected) ?? [];
  const unresolved = receipt?.pending.filter(row => !isReceiptUnselected(row)) ?? [];
  const required = new Set(preview?.items.filter(i => selected.includes(i.item.client_ref)).flatMap(i => i.item.depends_on) ?? []);
  return (
    <main className="import-page ui-page">
      <PageHead
        scene="coast"
        title="AI 批次匯入"
        actions={<Link className="ui-glass" href={`/trip/${tripId}`}>← 返回旅程</Link>}>
        把旅行靈感，整理成下一趟出發。
      </PageHead>
      <ol className="import-steps" aria-label="匯入進度">
        {['準備資料', '預覽', '確認', '收據'].map((label, index) => (
          <li
            key={label}
            aria-current={step === index ? 'step' : undefined}
            data-complete={step > index}>
            <span>{step > index ? <Check aria-hidden="true" size={18} /> : index + 1}</span>
            <strong>{label}</strong>
          </li>
        ))}
      </ol>
      <Notice role="status" className="import-banner">
        {local ? '本機合成資料庫：匯入與收據會持久保存' : '預覽模式：尚未連接正式資料'}
      </Notice>
      {preview || receipt ? (
        <div className="import-loaded">
          <p>已載入：{fileName || (text ? '貼上的 JSON' : '匯入批次')} · {preview?.items.length ?? Object.values(receipt!.counts).reduce((sum, count) => sum + count, 0)} 項</p>
          <Button variant="ghost" disabled={busy} onClick={() => {
            setPreview(undefined);
            setReceipt(undefined);
            setDialog(false);
          }}>重新選擇</Button>
        </div>
      ) : <Card className="import-input">
        <div className="import-actions" aria-label="選擇匯入方式">
          <Button variant="secondary" disabled={busy} aria-pressed={entry === 'conversation'} onClick={() => setEntry('conversation')}>從 AI 對話加入</Button>
          <Button variant="ghost" disabled={busy} aria-pressed={entry === 'advanced'} onClick={() => setEntry('advanced')}>選檔與進階 JSON</Button>
        </div>
        {entry === 'conversation' && <section className="import-conversation">
          <h2>從 AI 對話加入</h2>
          <p>先複製提示詞到你的 AI 對話，再把回覆貼回來。App 不會主動傳送資料，確認前不新增候選或行程。</p>
          <label className="ui-field" htmlFor="candidate-prompt">提示詞全文</label>
          <textarea ref={promptRef} id="candidate-prompt" className="ui-input" readOnly value={candidatePrompt()} rows={12} />
          <div className="import-actions">
            <Button variant="secondary" icon={<Copy aria-hidden="true" />} onClick={() => void copy(candidatePrompt())}>複製提示詞</Button>
            <Button variant="ghost" onClick={() => { promptRef.current?.focus(); promptRef.current?.select(); }}>選取全文</Button>
            <Button variant="secondary" onClick={() => editReply(JSON.stringify(aiSample, null, 2))}>載入合成範例</Button>
          </div>
          <p className="ui-muted">範例是 10 筆合成首爾候選，與真實店家無關。來源一律待查，費用只供估算。</p>
          <label className="ui-field" htmlFor="candidate-reply">貼上 AI 回覆</label>
          <textarea id="candidate-reply" className="ui-input" rows={12} value={reply} onChange={event => editReply(event.target.value)} />
          <div className="import-actions">
            <Button disabled={busy || !reply.trim()} busy={busy} onClick={() => void run(async () => {
              if (new TextEncoder().encode(reply).length > 1048576) throw new Error('回覆超過 1 MB，請縮短內容');
              draft.current ??= { requestId: `ai-${crypto.randomUUID()}`, pastedOn: new Date().toLocaleDateString('sv-SE') };
              const version = replyVersion.current;
              setSelected([]);
              const response = await previewMock(tripId, reply, false, await token(), draft.current);
              if (version !== replyVersion.current) return;
              if (!response.ok) throw new Error(response.error);
              setPreview(response.data.preview); setHistory(response.data.history);
              setText(JSON.stringify(response.data.preview.request));
              setSelected(previewSelection('conversation', response.data.preview.confirmableRefs)); setFilter('all'); setReceipt(undefined); setMessage('');
            })}>預覽候選</Button>
            <Button variant="ghost" onClick={() => void copy(repairPrompt)}>複製修正提示</Button>
            <Button variant="ghost" disabled={busy} onClick={() => { draft.current = undefined; setPreview(undefined); setReceipt(undefined); setMessage('已建立新批次；同一內容確認後也可能再次新增，請先查匯入歷史'); }}>建立新批次</Button>
          </div>
          <p className="ui-muted">同一草稿重試沿用批次。修改回覆會建立新版本並要求重新預覽。重新整理後不會自動重送，請先查下方匯入歷史。</p>
        </section>}
        <div hidden={entry !== 'advanced'}>
        <div
          onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.preventDefault();
            chooseFile(event.dataTransfer.files[0]);
          }}
          className="import-drop">
          <span className="ui-bubble" data-tint="c"><FileJson aria-hidden="true" /></span>
          <h2>帶上你的旅行清單</h2>
          <p>選擇 JSON 檔案<br />逐項預覽內容與差異<br />確認後才寫入旅程</p>
          <label className="ui-btn ui-btn-secondary import-file">
            <Upload aria-hidden="true" size={20} />選擇 .json 檔案
            <input
              type="file"
              accept=".json,application/json"
              onChange={event => chooseFile(event.target.files?.[0])} />
          </label>
          <p className="ui-muted">{fileName || '也可以拖放檔案至此，最大 1 MB'}</p>
        </div>
        <Disclosure summary="如何取得 JSON？">
          <p>請使用支援本應用程式匯入格式的工具匯出 JSON，保留來源與查證日期。匯入目標需為目前旅程，可在進階區複製旅程編號。</p>
          <p>{local ? '只使用本機合成資料，行程僅寫入非正式草稿方案。' : '模擬模式：MOCK 暫存僅供演練；重新啟動或工作區到期後消失。'}檔案備註只作資料。</p>
        </Disclosure>
        <Disclosure summary="進階：貼上 JSON">
          <label className="ui-field" htmlFor="import-json">貼上 JSON</label>
          <textarea
            className="ui-input"
            id="import-json"
            value={text}
            onChange={event => {
              setText(event.target.value);
              setFileName('');
              setPreview(undefined);
              setReceipt(undefined);
            }}
            rows={10} />
          <div className="import-target">
            <span>目前旅程：<code>{tripId}</code></span>
            <Button
              variant="ghost"
              icon={<Copy aria-hidden="true" />}
              onClick={() => void run(async () => {
                await navigator.clipboard.writeText(tripId);
                setMessage('已複製旅程編號');
              })}>複製編號</Button>
          </div>
        </Disclosure>
        <Disclosure summary="整批同時成功的設定">
          <label className="import-check">
            <input
              type="checkbox"
              checked={atomic}
              onChange={event => {
                setAtomic(event.target.checked);
                setPreview(undefined);
              }} />整批同時成功（確認前零寫入）
          </label>
          <p>開啟後，所有項目必須能一併處理。若有衝突或拒絕項目，整批保留，請先修正後再確認。</p>
        </Disclosure>
        <Button
          busy={busy}
          disabled={busy || !text}
          icon={<FileJson aria-hidden="true" />}
          onClick={() => void run(async () => {
            const response = await previewMock(tripId, text, atomic, await token());
            if (!response.ok) throw new Error(response.error);
            const result = response.data;
            setPreview(result.preview);
            setFilter('all');
            setHistory(result.history);
            setReceipt(undefined);
            setSelected(previewSelection('advanced', result.preview.confirmableRefs));
            setMessage('');
          })}>驗證並預覽</Button>
        </div>
      </Card>}
      {error && <Notice tone="danger" role="alert">
        <p>操作未完成，請檢查內容後重試。輸入已保留。</p>
        <p>{friendlyError(error)}</p>
        <Disclosure summary="技術資料">
          <pre>{error}</pre>
        </Disclosure>
      </Notice>}
      {copyFallback && <div>
        <label className="ui-field" htmlFor="copy-fallback">手動複製文字</label>
        <textarea id="copy-fallback" className="ui-input" rows={8} value={copyFallback} readOnly onFocus={event => event.target.select()} />
      </div>}
      {message && <Notice tone="success" role="status">{message}</Notice>}
      {preview && !receipt && (
        <section className="import-preview">
          <div className="ui-section-head">
            <h2 ref={previewHeading} tabIndex={-1}>匯入預覽</h2>
            <Badge>尚未寫入</Badge>
          </div>
          <p className="ui-muted">相依項必須一併勾選。確認後才會寫入{mode}。</p>
          {preview.items.some(i => i.item.sources.length > 1) && <Notice tone="warning" data-testid="ai-source-review">
            來源說法待核對：{preview.items.filter(i => i.item.sources.length > 1).map(i => itemTitle(i.item)).join('、')}。請先核對各來源，App 不會裁定哪個說法正確。
          </Notice>}
          {entry === 'conversation' && <>
            <p className="ui-muted">每個新預覽從 0 筆開始選取。來源紀錄包含系統補上的對話出處，不代表獨立查證。</p>
            <div className="import-actions" aria-label="選取候選">
              <Button variant="secondary" disabled={busy || !preview.confirmableRefs.length} onClick={() => setSelected([...preview.confirmableRefs])}>全選可匯入（{preview.confirmableRefs.length}）</Button>
              <Button variant="ghost" disabled={busy || !selected.length} onClick={() => setSelected([])}>全部取消</Button>
            </div>
          </>}
          <div className="import-counts" aria-label="篩選預覽項目">
            <button
              className="ui-chip"
              aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}>
              <strong className="ui-num">{preview.items.length}</strong>全部
            </button>
            {classes.map(c => {
              const count = preview.items.filter(i => i.classification === c).length;
              return <button
                key={c}
                className="ui-chip"
                data-empty={!count}
                disabled={!count}
                aria-disabled={!count}
                aria-pressed={filter === c}
                onClick={() => setFilter(c)}>
                <strong className="ui-num">{count}</strong>{labels[c]}
              </button>;
            })}
          </div>
          {classes.filter(c => (filter === 'all' || filter === c) && preview.items.some(i => i.classification === c)).map(c => (
            <section key={c} className="import-class">
              <h3>{labels[c]}（{preview.items.filter(i => i.classification === c).length}）</h3>
              {preview.items.filter(i => i.classification === c).map(i => (
                <Card key={i.item.client_ref} className="import-item">
                  <div className="import-item-head">
                    <label className="import-check">
                      <input
                        type="checkbox"
                        aria-label={`選取 ${i.item.client_ref}`}
                        checked={selected.includes(i.item.client_ref)}
                        disabled={!preview.confirmableRefs.includes(i.item.client_ref)}
                        onChange={event => setSelected(current => toggleSelection(current, preview.confirmableRefs, i.item.client_ref, event.target.checked))} />
                      <span className="sr-only">{itemTitle(i.item)}</span>
                    </label>
                    <PlaceArt place={placeFor(String(i.item.payload.category ?? ''), itemTitle(i.item))} />
                    <div>
                      <div className="import-item-badges">
                        {i.item.sources.some(s => s.status !== 'verified') && <Badge tone="warning">待查</Badge>}
                        {i.item.sources.filter(s => s.description?.includes('來源日期：')).length > 1 && <Badge tone="warning">來源說法待核對</Badge>}
                        {i.item.kind === 'candidate' && <Badge>{candidateCategories[String(i.item.payload.category === 'lodging' ? 'accommodation' : i.item.payload.category === 'emergency_medical' ? 'medical' : i.item.payload.category) as keyof typeof candidateCategories] ?? '分類未提供'}</Badge>}
                        <Badge tone="neutral">{c === 'FILL_BLANKS' ? '補齊・' : ''}{kindLabels[i.item.kind] ?? '匯入項目'}</Badge>
                        {(c === 'REQUIRES_CONFIRMATION' || i.reasons.includes('preview_confirmation_required')) && <Badge tone="warning">待確認</Badge>}
                      </div>
                      <h4>{itemTitle(i.item)}</h4>
                    </div>
                  </div>
                  {required.has(i.item.client_ref) && <p className="import-dependency">相依項目：{selected.includes(i.item.client_ref) ? '已一併選取' : '請一併勾選'}</p>}
                  {i.item.depends_on.length > 0 && <p className="ui-muted">需要：{i.item.depends_on.map(ref => {
                    const dependency = preview.items.find(row => row.item.client_ref === ref);
                    return dependency ? itemTitle(dependency.item) : ref;
                  }).join('、')}</p>}
                  {i.reasons.some(reason => reason !== 'preview_confirmation_required') && (
                    <p>{[...new Set(i.reasons.filter(reason => reason !== 'preview_confirmation_required').map(reasonLabel))].join('、')}</p>
                  )}
                  {i.warnings.length > 0 && <Notice tone="warning">來源有待查證或推估內容，請先核對。檢查日不是公告日。</Notice>}
                  {i.item.kind === 'candidate' && <p>{String(i.item.payload.name_local ?? '')} · {String(i.item.payload.city ?? '')} · {String(i.item.payload.description ?? '')}</p>}
                  {i.item.kind === 'candidate' && <p>{costLabel(i.item.payload.estimated_cost)}</p>}
                  {i.item.sources.length > 1 && <p>{i.item.sources.map(s => `${s.title}：${s.description ?? '待查'}`).join('；')}</p>}
                  <ImportItemDetails row={i} />
                </Card>
              ))}
            </section>
          ))}
          <div className="import-selection">
            <div>
              <strong aria-live="polite" aria-atomic="true">{entry === 'conversation' ? `已選 ${selected.length}／${preview.confirmableRefs.length}` : `已選 ${selected.length} 項`}</strong>
              <p className="ui-muted">此預覽尚未寫入</p>
            </div>
            <Button
              disabled={busy || !writable.length}
              icon={<Check aria-hidden="true" />}
              onClick={openConfirmation}>確認所選項目</Button>
          </div>
          <Modal
            isOpen={dialog}
            onClose={() => { if (!busy) closeConfirmation(); }}
            title="確認本次預覽">
            <p>現在寫入 {mode}：{writable.length} 筆</p>
            <p>目標：目前旅程。重複與拒絕項目不寫入。</p>
            <p>保留待處理：{preview.items.filter(i => !writable.includes(i) && !['DUPLICATE', 'REJECTED'].includes(i.classification)).length} 筆。此確認僅限本次預覽；資料變更後需重新確認。</p>
            <Disclosure summary="技術資料">
              <p>旅程：{tripId}</p>
              <p>{writable.map(i => i.item.client_ref).join('、')}</p>
            </Disclosure>
            <div className="import-actions">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={closeConfirmation}>取消</Button>
              <Button
                busy={busy}
                disabled={busy}
                onClick={() => void run(async () => {
                  const response = await applyMock(tripId, selected, preview.hash, await token());
                  if (!response.ok) throw new Error(response.error);
                  const result = response.data;
                  setReceipt(result);
                  setHistory(rows => [...rows.filter(r => r.batchId !== result.batchId), result]);
                  closeConfirmation();
                })}>套用至 {mode}</Button>
            </div>
          </Modal>
        </section>
      )}
      {receipt && (
        <Card className="import-receipt">
          <span className="ui-bubble" data-tint="c"><Check aria-hidden="true" /></span>
          <h2>匯入收據</h2>
          <p>{mode} 新增 {receipt.createdIds.length} 筆、更新 {receipt.updatedIds.length} 筆、未匯入 {receipt.pending.length} 筆</p>
          <div className="import-results">{Object.entries(receipt.committed).map(([ref, id], index) => <div key={ref}>
            <Check aria-hidden="true" size={18} />
            <strong>{preview?.items.find(i => i.item.client_ref === ref) ? itemTitle(preview.items.find(i => i.item.client_ref === ref)!.item) : `匯入項目 ${index + 1}`}</strong>
            <Badge tone="success">已匯入</Badge>
            <span className="sr-only">{id}</span>
          </div>)}</div>
          <p>重複略過 {receipt.counts.DUPLICATE} 筆：相同候選不重複新增。衝突待處理 {receipt.counts.CONFLICT} 筆：保留原內容，請先核對。</p>
          {unselected.length > 0 && <section aria-label="未勾選項目">
            <h3>未勾選 {unselected.length} 筆（未匯入，可重新預覽再加入）</h3>
            {unselected.map(i => <p key={i.item.client_ref}>{itemTitle(i.item)}：未勾選，未匯入</p>)}
          </section>}
          {unresolved.map(i => <p key={i.item.client_ref}>{itemTitle(i.item)}：{labels[i.classification]} · {i.reasons.filter(reason => reason !== 'preview_confirmation_required').map(reasonLabel).join('、')}</p>)}
          <Link href={`/trip/${tripId}/plan`} className="ui-btn ui-btn-secondary">查看候選池</Link>
          <Link href={`/trip/${tripId}`} className="ui-btn ui-btn-ghost">查看旅程</Link>
          <Disclosure summary="來源"><p>來源紀錄包含系統補上的對話出處，不代表獨立查證；請核對原始說法。</p>{receipt.sources?.map(row => <div key={row.client_ref}>
            <p>{row.client_ref}</p>
            {row.sources.map((source, index) => <p key={index}>{source.visibility === 'personal' ? '私人來源' : '來源'}：{source.title ?? source.platform} · {source.url ?? '無網址'} · {fieldLabels[source.field] ?? '其他欄位'} · {source.description ?? ''} · 貼入／取得：{source.obtained_on} · {source.status === 'verified' ? '已查證' : '待查'}</p>)}</div>)}</Disclosure>
          <Disclosure summary="未匯入項目與警告">{unresolved.map(i => <p key={i.item.client_ref}>{itemTitle(i.item)}：{labels[i.classification]} · {i.reasons.filter(reason => reason !== 'preview_confirmation_required').map(reasonLabel).join('、')}</p>)}{receipt.warnings.length > 0 && <p>部分來源仍需查證，檢查日期不代表公告日期。</p>}</Disclosure>
          <Disclosure summary="技術資料">
            <p>{receipt.batchId}</p>
            <p>{classes.map(c => `${labels[c]} ${receipt.counts[c]}`).join('；')}</p>
            <pre>{JSON.stringify({ committed: receipt.committed, warnings: receipt.warnings }, null, 2)}</pre>
          </Disclosure>
          {receipt.pending.length > 0 && receiptMatchesText(receipt) && <Button
            variant="secondary"
            disabled={busy || !text.trim()}
            onClick={() => void run(async () => {
              const response = await previewMock(tripId, text, atomic, await token());
              if (!response.ok) throw new Error(response.error);
              setPreview(response.data.preview);
              setSelected(previewSelection(entry, response.data.preview.confirmableRefs));
              setReceipt(undefined);
            })}>重新預覽未匯入項目</Button>}
        </Card>
      )}
      {undoResult && undoResult.protectedRows.length > 0 && <Card>
        <h2>未撤銷的項目</h2>
        {undoResult.protectedRows.map((row, index) => <div key={row.id}>
          <p>項目 {index + 1}：已有後續工作，予以保留（{row.reasons.map(protectionLabel).join('、')}）</p>
          <Disclosure summary="技術資料">{row.id}</Disclosure>
        </div>)}</Card>}
      <section className="import-history">
        <h2>匯入歷史（{mode}）</h2>
        {!history.length && <p className="import-history-empty ui-muted">尚無匯入批次，完成匯入後會顯示在這裡。</p>}
        {history.map(r => <Card key={r.batchId} className="import-history-card">
          <time dateTime={r.at}>{new Date(r.at).toLocaleString('zh-TW')}</time>
          <p>新增 {r.createdIds.length} 筆・更新 {r.updatedIds.length} 筆</p>
          <div className="import-actions">
            <Button variant="secondary" disabled={busy} onClick={() => {
              if (preview?.request.request_id !== r.requestId) {
                setPreview(undefined); setSelected([]); setFileName('');
              }
              setUndoResult(undefined); setError(''); setMessage(''); setReceipt(r);
            }}>查看收據</Button>
            <Button
              disabled={busy}
              variant="ghost"
              className="import-undo"
              icon={<Undo2 aria-hidden="true" />}
              onClick={() => void run(async () => {
                const response = await undoMock(tripId, r.batchId, await token());
                if (!response.ok) throw new Error(response.error);
                const result = response.data;
                setUndoResult(result);
                setMessage(`撤銷完成：${result.undoableIds.length} 筆；保留已變更 ${result.protectedRows.length} 筆；已撤銷 ${result.noopIds.length} 筆`);
              })}>撤銷批次</Button>
          </div>
          <Disclosure summary="撤銷會保留什麼？">
            <p>只撤銷仍可安全復原的匯入內容。後續修改、私人備註會保留；已排行程、付款或其他引用也會保留。</p>
          </Disclosure>
          <Disclosure summary="技術資料">{r.batchId}</Disclosure>
        </Card>)}
      </section>
    </main>
  );
}
