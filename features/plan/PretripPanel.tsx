'use client';
import { useDndMonitor, useDroppable } from '@dnd-kit/core';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSessionMutation } from '@/features/auth/useSessionMutation';
import { captureSessionOperation, confirmInSession, sessionGeneration } from '@/features/auth/sessionBoundary';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Disclosure } from '@/components/ui/pieces';
import { PlaceArt } from '@/components/scene/PlaceArt';
import { placeFor } from '@/lib/scene';
import { Plus, Lock, MapPin, Coffee, ShoppingBag, Bed, Star } from 'lucide-react';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmDialog';
import { timeLabel } from '@/features/travel/time-label';
import CandidateCard from './CandidateCard';
import PlanComparison from './PlanComparison';
import Modal from '@/components/Modal';
import type { Trip, BucketItem } from '@/lib/types';
import { useDestinations } from '@/features/destinations/hooks';
import { currencyExponents, type Currency } from '@/lib/domain/money';
import { DESTINATIONS } from '@/lib/featureFlags';
import { recycleErrorMessage } from '@/features/recycle/errors';
import { recycleApi } from '@/features/recycle/api';
import { pretripApi } from './pretripApi';
import { candidateCategories, intentions, placementCount } from './pretrip';
const emptyCandidate = { title: '', category: 'spot', price: '', address: '', lat: '', lng: '', sourceUrl: '', privateNote: '', privateSourceUrl: '', intent: 'discuss' };
const field = 'w-full rounded-xl p-2 bg-[var(--color-bg-page)] border border-[var(--color-border)]';
export default function PretripPanel({ trip, disabled = false, showDayZero = false }: {
  trip: Trip;
  disabled?: boolean;
  showDayZero?: boolean;
}) {
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const [unvoted, setUnvoted] = useState<Set<string> | null>(null);
  const [placing, setPlacing] = useState<BucketItem | null>(null);
  const [time, setTime] = useState('');
  const destination = useDestinations(trip.id);
  const [estimateCurrency, setEstimateCurrency] = useState<Currency>('TWD');
  const { myId } = useCurrentMember();
  const client = useQueryClient();
  const { setNodeRef: setPoolNodeRef } = useDroppable({ id: "bucket-pool" });
  const query = useQuery({ queryKey: ['pretrip', trip.id], queryFn: () => pretripApi.list(trip.id), refetchOnWindowFocus: true, refetchInterval: 20000 });
  const [selected, setSelected] = useState<string | null>(null), [compare, setCompare] = useState(false), [add, setAdd] = useState(false);
  const [showPlaced, setShowPlaced] = useState(false), [listId, setListId] = useState(''), [listName, setListName] = useState('');
  const [error, setError] = useState(''), [name, setName] = useState(''), [day, setDay] = useState(1);
  const [form, setForm] = useState(emptyCandidate);
  const data = query.data, planId = selected ?? trip.active_plan_id ?? null;
  const mutation = useSessionMutation({
    mutationFn: async ({ action, payload }: {
      action: string;
      payload: Record<string, unknown>;
    }) => {
      if (disabled)
        throw new Error('規劃資料尚未就緒');
      const operation = captureSessionOperation();
      if (action === 'recycle_candidate') {
        const r = await operation.run(() => recycleApi.write('candidate', String(payload.id), 'delete', trip.version ?? 0));
        if (r.error)
          throw new Error(r.error.message);
        return r.data as {
          id: string;
          version: number;
        };
      }
      return operation.run(() => pretripApi.write(trip.id, action, payload, trip.version ?? 0));
    }, onSuccess: async () => {
      setError('');
      await Promise.all(['pretrip', 'trip', 'plan', 'itinerary'].map(key => client.invalidateQueries({ queryKey: [key, trip.id] })));
    }, onError: (e: Error) => { setError(e.message.includes('RECYCLE_') ? recycleErrorMessage(e) : e.message.includes('CONFLICT') ? '資料已更新，請重新整理後再試。' : '操作失敗，請確認權限、旅程狀態與資料。'); void client.invalidateQueries({ queryKey: ['trip', trip.id] }); }
  });
  const run = (action: string, payload: Record<string, unknown>) => mutation.mutateAsync({ action, payload });
  const latestRun = useRef(run);
  useEffect(() => { latestRun.current = run; });
  const writable = !disabled && ['planning', 'ongoing'].includes(trip.manual_lifecycle ?? trip.lifecycle ?? '') && !!data?.eligible.some(m => m.member_id === myId);
  useDndMonitor({
    onDragEnd: ({ active, over }) => {
      if (!writable || mutation.isPending || !planId || planId !== trip.active_plan_id || active.data.current?.type !== 'PretripCandidate' || !over?.id.toString().startsWith('cell-'))
        return;
      const slot = over.data.current;
      if (slot?.day === undefined || !slot.time)
        return;
      void run('place', { candidateId: (active.data.current.item as BucketItem).id, planId, day: slot.day, time: slot.time }).catch(() => { });
    }
  });
  if (query.isPending)
    return <p role="status" className="p-3">載入候選與方案…</p>;
  if (query.isError)
    return <div role="alert" className="p-3">候選與方案載入失敗
      <Button onClick={() => query.refetch()}>重試</Button>
    </div>;
  if (!data)
    return null;
  const visible = [...data.candidates].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? '') || a.id.localeCompare(b.id)).filter(c => (!unvoted || unvoted.has(c.id)) && (!listId || listId === '__unvoted__' || data.links.some(l => l.list_id === listId && l.candidate_id === c.id)) && (showPlaced || !placementCount(data.items, c.id, planId)));
  const selectedItems = data.items.filter(i => i.plan_id === planId).sort((a, b) => a.day - b.day || (a.start_time ?? '99').localeCompare(b.start_time ?? '99'));
  const dayCount = trip.end_date ? Math.round((Date.parse(trip.end_date) - Date.parse(trip.start_date)) / 86400000) + 1 : 1;
  const days = Array.from({ length: dayCount }, (_, i) => showDayZero ? i : i + 1);
  const dayLabel = (d: number) => {
    const date = new Date(`${trip.start_date}T12:00:00`);
    date.setDate(date.getDate() + d - (showDayZero ? 0 : 1));
    return `Day ${d} ${timeLabel(date.toLocaleDateString('sv-SE'))}（${'日一二三四五六'[date.getDay()]}）`;
  };
  const categoryIcons = [MapPin, MapPin, Coffee, ShoppingBag, Bed];
  return (<section ref={setPoolNodeRef} aria-label="候選與方案" className="plan-candidates">
    <div className="plan-panel-head">
      <h3>備選池與方案</h3>
      <div className="plan-plan-chips" role="group" aria-label="目前方案">
        {data.plans.map(p => <button
          key={p.id}
          className="ui-chip"
          aria-label={`${p.name}${p.id === trip.active_plan_id ? '（正式）' : ''}`}
          aria-pressed={planId === p.id}
          onClick={() => setSelected(p.id)}
        >{p.name} {p.id === trip.active_plan_id && <span>★ 正式</span>}</button>)}
      </div>
      <div className="plan-action-row">
        <Button variant="secondary" onClick={() => setCompare(true)}>比較方案</Button>
        <Button
          icon={<Plus aria-hidden="true" />}
          disabled={!writable || mutation.isPending}
          onClick={() => { setEstimateCurrency(destination.segment?.currency ?? (Object.hasOwn(currencyExponents, trip.base_currency ?? '') ? trip.base_currency as Currency : 'TWD')); setAdd(true); }}
        >新增候選</Button>
      </div>
      <div className="plan-filter-row">
        <select aria-label="候選清單" className={field} value={listId} onChange={e => {
          const value = e.target.value;
          setListId(value);
          // Snapshot the filter: submitting a vote must not remove a card under the finger.
          setUnvoted(value === '__unvoted__' ? new Set(data.candidates.filter(c => !data.votes.some(v => v.candidate_id === c.id && v.member_id === myId)).map(c => c.id)) : null);
        }}>
          <option value="">全部候選</option>
          <option value="__unvoted__">我還沒投</option>
          {data.lists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        <label className="plan-check plan-placed-toggle" data-checked={showPlaced}>
          <input type="checkbox" checked={showPlaced} onChange={e => setShowPlaced(e.target.checked)} />
          顯示已安排</label>
      </div>
      {unvoted && <p className="ui-muted text-xs">投票後留在原位；切換篩選可更新清單。</p>}
    </div>
    {error && <p role="alert">{error}</p>}
    {!writable && <p className="plan-shared-note">目前僅供檢視，無法投票或更改安排。</p>}
    <div className="plan-candidate-list">
      {!visible.length && <div className="plan-empty">
        <PlaceArt place="place" />
        <p>{data.candidates.length ? '這個篩選沒有候選，試試顯示已安排。' : '把想去的地方放進來，一起決定下一站。'}</p>
      </div>}
      {visible.map(c => <CandidateCard
        key={`${c.id}-${myId}-${sessionGeneration()}`}
        candidate={c}
        data={data}
        myId={myId}
        planId={planId}
        tripId={trip.id}
        currency={trip.base_currency ?? 'TWD'}
        writable={writable}
        busy={mutation.isPending && mutation.variables?.action !== 'vote'}
        official={!!planId && planId === trip.active_plan_id}
        run={run}
        onPlace={() => { setPlacing(c); setDay(days.includes(day) ? day : days[0]); setTime(''); }}
      />)}
    </div>
    <section className="plan-timeline" aria-label="此方案安排">
      <h4>此方案安排</h4>
      {[...new Set(selectedItems.map(i => i.day))].map(d => <div key={d}>
        <h5>{dayLabel(d)}</h5>
        {selectedItems.filter(i => i.day === d).map(i => <div key={i.id} className="plan-timeline-stop">
          <PlaceArt place={placeFor(data.candidates.find(c => c.id === i.candidate_id)?.category, i.location)} />
          <div>
            <span className="ui-muted">{i.start_time ? timeLabel(`${trip.start_date}T${i.start_time}`, undefined, false) : '時間未定'}</span>
            <p>{i.location}</p>
          </div>
          {i.candidate_id && <Button
            variant="ghost"
            aria-label="移除此安排"
            disabled={!writable || mutation.isPending}
            onClick={() => { void run('unplace', { itemId: i.id }).catch(() => { }); }}
          >移除</Button>}
        </div>)}
      </div>)}
      {!selectedItems.length && <p className="ui-muted">選個候選，排入第一站。</p>}
    </section>
    <Disclosure summary="管理方案與清單">
      <fieldset disabled={!writable || mutation.isPending} className="space-y-3">
        <div className="plan-action-row">
          <Input aria-label="新方案名稱" placeholder="方案 A／B／C" value={name} onChange={e => setName(e.target.value)} />
          <Button
            variant="secondary"
            disabled={!name.trim() || data.plans.length >= 3}
            onClick={() => { void run('create_plan', { name }).then(r => { setSelected(r.id); setName(''); }).catch(() => { }); }}
          >建立方案</Button>
        </div>
        <div className="plan-action-row">
          <Input aria-label="新清單名稱" value={listName} onChange={e => setListName(e.target.value)} />
          <Button
            variant="secondary"
            disabled={!listName.trim()}
            onClick={() => { void run('create_list', { name: listName }).then(() => setListName('')).catch(() => { }); }}
          >建立清單</Button>
        </div>
      </fieldset>
    </Disclosure>
    <Modal isOpen={!!placing} onClose={() => setPlacing(null)} title={`排入行程：${placing?.title ?? ''}`}>
      <div className="plan-sheet space-y-4">
        <div className="ui-chips" aria-label="排入方案">
          {data.plans.map(p => <button className="ui-chip" key={p.id} aria-pressed={planId === p.id} onClick={() => setSelected(p.id)}>{p.name}{p.id === trip.active_plan_id ? ' ★ 正式' : ''}</button>)}
        </div>
        <div className="ui-chips" aria-label="安排天數">
          {days.map(d => <button key={d} className="ui-chip" aria-pressed={day === d} onClick={() => setDay(d)}>{dayLabel(d)}</button>)}
        </div>
        <div className="ui-chips" aria-label="安排時間">
          {[['10:00', '上午 10:00'], ['12:00', '中午 12:00'], ['15:00', '下午 15:00'], ['18:00', '晚上 18:00'], ['', '時間未定']].map(([value, label]) => <button key={label} className="ui-chip" aria-pressed={time === value} onClick={() => setTime(value)}>{label}</button>)}
        </div>
        <label className="ui-field">自訂時間
          <Input type="time" aria-label="安排時間（可留空）" value={time} onChange={e => setTime(e.target.value)} />
        </label>
        <Button
          busy={mutation.isPending}
          disabled={!writable || !planId}
          onClick={() => {
            const operation = captureSessionOperation();
            void operation.run(() => run('place', { candidateId: placing!.id, planId, day, ...(time ? { time } : {}) })).then(result => {
              setPlacing(null);
              toast(`已排入 Day ${day} ${time || '時間未定'}`, 'success', 5000, result.id ? { label: '復原', run: () => { void operation.run(() => latestRun.current('unplace', { itemId: result.id })).catch(() => { }); } } : undefined);
            }).catch(() => { });
          }}
        >確認排入</Button>
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
    <Modal isOpen={compare} onClose={() => setCompare(false)} title="比較方案" size="wide">
      <PlanComparison
        data={data}
        official={trip.active_plan_id}
        currency={trip.base_currency ?? 'TWD'}
        disabled={!writable || trip.organizer_member_id !== myId || mutation.isPending}
        onApply={(id, planName) => {
          void confirmInSession(() => confirm({ message: `選用「${planName}」作為正式方案？正式行程將改為此方案的安排，原方案保留。航班、住宿、票券與已付支出不變。`, confirmText: '確認選用' })).then(ok => {
            if (ok)
              void run('apply', { planId: id }).then(() => { setSelected(id); setCompare(false); }).catch(() => { });
          });
        }}
      />
      {error && <p role="alert">{error}</p>}
    </Modal>
    <Modal isOpen={add} onClose={() => setAdd(false)} title="新增候選">
      <form
        className="plan-sheet space-y-4"
        onSubmit={e => { e.preventDefault(); void run('candidate', { ...form, currency: estimateCurrency, price: form.price === '' ? null : Number(form.price), lat: form.lat === '' ? null : Number(form.lat), lng: form.lng === '' ? null : Number(form.lng) }).then(() => { setAdd(false); setForm(emptyCandidate); }).catch(() => { }); }}
      >
        <label className="ui-field">名稱
          <Input required aria-label="候選名稱" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
        </label>
        <div role="radiogroup" aria-label="候選分類" className="plan-category-options">
          {Object.entries(candidateCategories).filter(([key]) => key !== 'attraction').map(([key, label], i) => {
            const Icon = categoryIcons[i] ?? MapPin;
            return <button
              type="button"
              role="radio"
              aria-checked={form.category === key}
              className="ui-chip"
              key={key}
              onClick={() => setForm({ ...form, category: key })}
            >
              <Icon aria-hidden="true" size={18} />
              {label}</button>;
          })}
        </div>
        <div className="plan-price-row">
          <label className="ui-field">預估價格
            <Input
              aria-label="預估價格"
              type="number"
              step="any"
              min="0"
              value={form.price}
              onChange={e => setForm({ ...form, price: e.target.value })}
            />
          </label>
          {DESTINATIONS && <label className="ui-field">候選幣別
            <select
              aria-label="候選幣別"
              className={field}
              value={estimateCurrency}
              onChange={e => setEstimateCurrency(e.target.value as Currency)}
            >{Object.keys(currencyExponents).map(c => <option key={c}>{c}</option>)}</select>
          </label>}
        </div>
        <div className="ui-chips" role="radiogroup" aria-label="意向">
          {Object.entries(intentions).map(([key, label]) => <button
            key={key}
            type="button"
            role="radio"
            aria-checked={form.intent === key}
            className="ui-chip"
            onClick={() => setForm({ ...form, intent: key })}
          >{key === 'must' && <Star size={16} aria-hidden="true" />}{label}</button>)}
        </div>
        <Disclosure summary="更多資料">
          <div className="space-y-3">
            {([['address', '地址'], ['lat', '緯度'], ['lng', '經度'], ['sourceUrl', '可分享來源網址'], ['privateNote', '私人備註'], ['privateSourceUrl', '私人來源網址']] as const).map(([key, label]) => <label className="ui-field" key={key}>{key.startsWith('private') && <Lock size={14} aria-hidden="true" />}{label}
              <Input
                aria-label={label}
                type={['lat', 'lng'].includes(key) ? 'number' : key.includes('Url') ? 'url' : 'text'}
                step="any"
                value={form[key]}
                onChange={e => setForm({ ...form, [key]: e.target.value })}
              />
            </label>)}
          </div>
        </Disclosure>
        <Button type="submit" disabled={!writable || mutation.isPending}>儲存候選</Button>
        {error && <p role="alert">{error}</p>}
      </form>
    </Modal>
  </section>);
}
