'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { transportModes } from '@/lib/domain/travel';
import { useTravelSave } from './hooks';
import { bookingPrice, decimalPrice } from './pricing';
import { saveTransport } from './transportApi';
import { knownTransport, routeSummary, transportLabels, type RouteLeg } from './transport';
import type { Transport } from './types';
export function TransportForm({ tripId, initial, onSaved, onClose }: {
  tripId: string;
  initial?: Transport;
  onSaved: (row: Transport) => void;
  onClose: () => void;
}) {
  const [detailed, setDetailed] = useState(initial?.detailed ?? false);
  const [legs, setLegs] = useState<RouteLeg[]>(initial?.legs?.length ? initial.legs : [{ mode: 'unknown', minutes: null, timing: 'unknown' }]);
  const [mode, setMode] = useState(knownTransport(initial?.mode ?? ''));
  const summary = routeSummary(legs);
  const update = (i: number, patch: Partial<RouteLeg>) => setLegs(rows => rows.map((l, n) => n === i ? { ...l, ...patch } : l));
  const move = (i: number, offset: number) => setLegs(rows => { const next = [...rows];[next[i], next[i + offset]] = [next[i + offset], next[i]]; return next; });
  const save = useTravelSave(async (form: FormData, operation) => {
    const text = (key: string) => String(form.get(key) ?? '').trim() || null;
    const minutes = text('minutes');
    const price = bookingPrice(String(form.get('amount') ?? ''), String(form.get('currency') ?? ''));
    const dep = text('dep_local'), arr = text('arr_local');
    const input = {
      mode, operator: text('operator'), from_station: text('from_station'), to_station: text('to_station'), route_no: text('route_no'),
      dep_local: dep, dep_tz: dep ? text('dep_tz') : null, arr_local: arr, arr_tz: arr ? text('arr_tz') : null, platform_exit: text('platform_exit'),
      ...price, status: text('status') ?? 'estimate', verified_on: text('verified_on'), detailed, legs: detailed ? legs : [], minutes: !detailed && minutes !== null ? Number(minutes) : null
    };
    onSaved(await saveTransport(tripId, initial, input, operation));
  });
  return <form
    className="travel-form"
    onSubmit={e => { e.preventDefault(); save.mutate(new FormData(e.currentTarget)); }}
  >
    <label className="block">交通方式<select
      aria-label="交通方式"
      className="travel-select"
      value={mode}
      onChange={e => setMode(knownTransport(e.target.value))}
    >
      {transportModes.map(m => <option key={m} value={m}>
        {transportLabels[m]}
      </option>)}
    </select></label>
    <label className="block"><input type="checkbox" checked={detailed} onChange={e => setDetailed(e.target.checked)} /> 詳細交通</label>
    <details>
      <summary>路線名稱與起訖站（可略過）</summary>
      <div className="space-y-3">
        {(['route_no', 'from_station', 'to_station'] as const).map((key, i) => <label className="block" key={key}>
          {['路線名稱', '起站', '迄站'][i]}
          <Input name={key} defaultValue={initial?.[key] ?? ''} />
        </label>)}
      </div>
    </details>
    {detailed ? <>
      <p role="status">總時間 {summary.minutes === null ? '未定' : `${summary.minutes} 分鐘`} · {summary.transfers} 次轉乘</p>
      {legs.map((l, i) => <fieldset key={i} className="rounded-xl p-3 space-y-3 bg-[var(--color-surface-muted)]">
        <legend>路段 {i + 1}</legend>
        <label className="block">路段方式<select
          aria-label="路段方式"
          className="travel-select"
          value={l.mode}
          onChange={e => update(i, { mode: e.target.value as RouteLeg['mode'] })}
        >
          {Object.entries(transportLabels).map(([k, v]) => <option key={k} value={k}>
            {v}
          </option>)}
        </select></label>
        <label className="block">路段分鐘<Input
          type="number"
          min="0"
          max="100000"
          step="1"
          value={l.minutes ?? ''}
          onChange={e => update(i, { minutes: e.target.value === '' ? null : Number(e.target.value) })}
        /></label>
        {(['from', 'to'] as const).map((k, n) => <label className="block" key={k}>
          {['路段起站', '路段迄站'][n]}
          <Input value={l[k] ?? ''} maxLength={500} onChange={e => update(i, { [k]: e.target.value })} />
        </label>)}
        <details>
          <summary>班次與時間來源</summary>
          <div className="space-y-3 mt-3">
            {(['operator', 'route', 'service', 'platform', 'exit'] as const).map((k, n) => <label className="block" key={k}>
              {['營運商', '路線', '班次', '月台', '出口'][n]}
              <Input maxLength={500} value={l[k] ?? ''} onChange={e => update(i, { [k]: e.target.value })} />
            </label>)}
            <label className="block">時間來源<select
              aria-label="時間來源"
              className="travel-select"
              value={l.timing}
              onChange={e => update(i, { timing: e.target.value as RouteLeg['timing'], verifiedOn: undefined })}
            >
              <option value="unknown">未知</option>
              <option value="estimate">估計</option>
              <option value="timetable">時刻表</option>
            </select></label>
            {l.timing !== 'unknown' && <label className="block">查證日期<Input
              type="date"
              value={l.verifiedOn ?? ''}
              onChange={e => update(i, { verifiedOn: e.target.value || undefined })}
            /></label>}
          </div>
        </details>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={i === 0}
            onClick={() => move(i, -1)}
          >上移路段 {i + 1}</Button>
          <Button
            type="button"
            variant="secondary"
            disabled={i === legs.length - 1}
            onClick={() => move(i, 1)}
          >下移路段 {i + 1}</Button>
          <Button
            type="button"
            variant="ghost"
            disabled={legs.length === 1}
            onClick={() => setLegs(rows => rows.filter((_, n) => n !== i))}
          >移除路段 {i + 1}</Button>
        </div>
      </fieldset>)}
      <Button
        type="button"
        variant="secondary"
        disabled={legs.length >= 50}
        onClick={() => setLegs(rows => [...rows, { mode: 'unknown', minutes: null, timing: 'unknown' }])}
      >新增路段</Button>
    </> : <details>
      <summary>時間（可略過）</summary>
      <label className="block">總分鐘<Input
        name="minutes"
        type="number"
        min="0"
        max="100000"
        defaultValue={initial?.minutes ?? ''}
      /></label>
    </details>}
    <details>
      <summary>日期時間、費用與班次（可略過）</summary>
      <div className="space-y-3 mt-3">
        {(['operator', 'platform_exit', 'dep_local', 'dep_tz', 'arr_local', 'arr_tz'] as const).map((key, i) => <label className="block" key={key}>
          {['營運商', '月台／出口', '出發當地時間', '出發時區', '抵達當地時間', '抵達時區'][i]}
          <Input
            name={key}
            type={key.endsWith('_local') ? 'datetime-local' : 'text'}
            defaultValue={initial?.[key] ?? (key.endsWith('_tz') ? 'Asia/Seoul' : '')}
          />
        </label>)}
        <label className="block">原幣金額<Input
          name="amount"
          inputMode="decimal"
          defaultValue={decimalPrice(initial?.price_minor, initial?.currency)}
        /></label>
        <label className="block">幣別<select
          aria-label="幣別"
          name="currency"
          className="travel-select"
          defaultValue={initial?.currency ?? 'KRW'}
        >
          {['KRW', 'TWD', 'JPY', 'USD', 'EUR'].map(c => <option key={c}>
            {c}
          </option>)}
        </select></label>
        <label className="block">時間可信度<select
          aria-label="時間可信度"
          name="status"
          className="travel-select"
          defaultValue={initial?.status ?? 'estimate'}
        >
          <option value="estimate">估計</option>
          <option value="timetable">時刻表</option>
          <option value="verified">已查證</option>
        </select></label>
        <label className="block">整段查證日期<Input name="verified_on" type="date" defaultValue={initial?.verified_on ?? ''} /></label>
      </div>
    </details>
    <p className="text-sm">座位、個人票價與票券連結請於儲存後開啟「私人資料」。</p>
    {save.isError && <p role="alert">
      {save.error.message}
    </p>}
    <div className="travel-save">
      <Button type="submit" busy={save.isPending}>儲存交通</Button>
      <Button type="button" variant="ghost" onClick={onClose}>取消</Button>
    </div>
  </form>;
}
