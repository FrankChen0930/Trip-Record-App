'use client';
import { Landscape } from '@/components/scene/Landscape';
import { sceneFor } from '@/lib/scene';
import { zoneCity } from '@/features/travel/time-label';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { DESTINATIONS } from '@/lib/featureFlags';
import { currencyExponents } from '@/lib/domain/money';
import { useDestinations } from './hooks';
import type { Destination, DestinationSettings } from './api';
const field = 'min-h-11 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2';
export default function DestinationPanel({ trip, start, end, writable = false, showSelector = true }: {
  trip: string;
  start?: string;
  end?: string | null;
  writable?: boolean;
  showSelector?: boolean;
}) {
  const state = useDestinations(trip);
  const [draft, setDraft] = useState<DestinationSettings | null>(null);
  const [message, setMessage] = useState('');
  if (!DESTINATIONS)
    return null;
  if (state.query.isPending)
    return <p role="status">載入目的地…</p>;
  if (state.query.isError)
    return <p role="alert">目的地載入失敗
      <Button onClick={() => void state.query.refetch()}>重試</Button>
    </p>;
  const data = state.query.data!;
  const patch = (i: number, changes: Partial<Destination>) => setDraft(v => v ? { ...v, segments: v.segments.map((s, n) => n === i ? { ...s, ...changes } : s) } : v);
  return <Card className="shrink-0 text-sm space-y-3" aria-label="旅程目的地">
    <div className="flex flex-wrap items-end gap-3">
      {showSelector && <label>目前目的地
        <select aria-label="目前目的地" className={field} value={state.index} onChange={e => state.select(Number(e.target.value))}>
          {data.segments.length ? data.segments.map((s, i) => <option key={i} value={i}>{i + 1}．{s.country}／{s.city}</option>) : <option value={0}>尚未設定</option>}
        </select>
      </label>}
      {state.segment && <div className="plan-city-card">
        <Landscape scene={sceneFor(state.segment.city)} />
        <div>
          <h3 className="font-bold">{state.segment.city}</h3>
          <p>{state.segment.country} · {state.segment.currency} · {zoneCity(state.segment.timezone)}時間</p>
          <details>
            <summary>地圖與地區資料</summary>
            <p role="status" data-destination-defaults>{state.segment.language} · {state.segment.currency} · {state.segment.timezone} · 地圖中心 {state.segment.lat}, {state.segment.lng}</p>
          </details>
        </div>
      </div>}
      {writable && <Button
        variant="secondary"
        disabled={state.mutation.isPending}
        onClick={() => { setDraft(structuredClone(data)); setMessage(''); }}
      >編輯目的地與 Day 0</Button>}
    </div>
    {draft && <form
      className="mt-3 space-y-3"
      onSubmit={async (e) => {
        e.preventDefault(); try {
          await state.mutation.mutateAsync(draft);
          setDraft(null);
          setMessage('目的地已儲存');
        }
        catch {
          setMessage('儲存失敗，資料可能已更新，請取消後重新編輯。');
        }
      }}
    >
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={draft.day_zero} onChange={e => setDraft({ ...draft, day_zero: e.target.checked })} />
        全旅程從 Day 0 開始（所有裝置共用）</label>
      <p>日期須在旅程範圍內，依開始日期排序；跨城市移動當日可重疊。</p>
      {draft.segments.map((s, i) => <fieldset key={i} className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--color-border)] p-3">
        <legend>目的地 {i + 1}</legend>
        <div className="plan-city-card col-span-2">
          <Landscape scene={sceneFor(s.city)} />
          <strong>{s.city || '選擇下一座城市'}</strong>
        </div>
        {(['country', 'city', 'start_date', 'end_date', 'language', 'timezone', 'lat', 'lng'] as const).map(k => <label key={k}>{({ country: '國家', city: '城市', start_date: '開始日期', end_date: '結束日期', language: '語言', timezone: '時區', lat: '緯度', lng: '經度' })[k]}
          <Input
            required
            aria-label={`目的地 ${i + 1} ${({ country: '國家', city: '城市', start_date: '開始日期', end_date: '結束日期', language: '語言', timezone: '時區', lat: '緯度', lng: '經度' })[k]}`}
            type={k.endsWith('date') ? 'date' : k === 'lat' || k === 'lng' ? 'number' : 'text'}
            step="any"
            value={s[k]}
            onChange={e => patch(i, { [k]: k === 'lat' || k === 'lng' ? Number(e.target.value) : e.target.value })}
          />
        </label>)}
        <label>幣別
          <select
            aria-label={`目的地 ${i + 1} 幣別`}
            className={field}
            value={s.currency}
            onChange={e => patch(i, { currency: e.target.value as Destination['currency'] })}
          >{Object.keys(currencyExponents).map(c => <option key={c}>{c}</option>)}</select>
        </label>
        <div className="col-span-2 flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={i === 0}
            onClick={() => { const rows = [...draft.segments];[rows[i - 1], rows[i]] = [rows[i], rows[i - 1]]; setDraft({ ...draft, segments: rows }); }}
          >上移目的地 {i + 1}</Button>
          <Button
            type="button"
            variant="danger"
            onClick={() => setDraft({ ...draft, segments: draft.segments.filter((_, n) => n !== i) })}
          >移除目的地 {i + 1}</Button>
        </div>
      </fieldset>)}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={draft.segments.length >= 50}
          onClick={() => setDraft({ ...draft, segments: [...draft.segments, { country: '', city: '', start_date: start ?? '', end_date: end ?? start ?? '', language: 'zh-TW', currency: 'TWD', timezone: 'Asia/Taipei', lat: 25.033, lng: 121.5654 }] })}
        >新增目的地</Button>
        <Button disabled={state.mutation.isPending}>儲存目的地</Button>
        <Button type="button" variant="ghost" onClick={() => setDraft(null)}>取消目的地編輯</Button>
      </div>
    </form>}
    {message && <p role="status">{message}</p>}
  </Card>;
}
