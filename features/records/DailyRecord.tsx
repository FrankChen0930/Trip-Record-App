'use client';
import { useState, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSessionMutation } from '@/features/auth/useSessionMutation';
import { useMembership } from '@/features/management/hooks';
import { Button, Card, Disclosure, Notice, IconButton } from '@/components/ui';
import { PlaceArt } from '@/components/scene/PlaceArt';
import { placeFor } from '@/lib/scene';
import { Pencil, Star } from 'lucide-react';
import './daily-record.css';
import { recordsApi } from './api';
import { overlapWarnings, visitSummary, type Activity, type Participation } from './model';
export default function DailyRecord({ tripId, day, date, items }: { tripId: string; day: number; date: string; items: Activity[]; }) {
  const manualForm = useRef<HTMLDetailsElement>(null);
  const member = useMembership();
  const client = useQueryClient();
  const [location, setLocation] = useState('');
  const [key, setKey] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [rating, setRating] = useState('');
  const [visitDate, setVisitDate] = useState('');
  const [draftChoices, setDraftChoices] = useState<Record<string, Participation>>({});
  const query = useQuery({
    queryKey: ['records', member.data?.id, tripId],
    queryFn: async () => ({
      visits: await recordsApi.visits(tripId),
      choices: await recordsApi.participation(tripId),
      state: await recordsApi.state(tripId),
    }),
    enabled: !!member.data,
  });
  const mutation = useSessionMutation({
    mutationFn: async (run: () => Promise<unknown>) => run(),
    onError: async () => {
      await client.invalidateQueries({ queryKey: ['records'] });
      setDraftChoices({});
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['records'] });
      await client.invalidateQueries({ queryKey: ['itinerary', 'home-footprints'] });
      setDraftChoices({});
    },
  });
  function participate(item: string, skipped: boolean, group: string) {
    // Capture values before React restores a controlled input or the event target changes.
    setDraftChoices(previous => ({ ...previous, [item]: { itinerary_id: item, member_id: member.data!.id, subgroup: group, skipped } }));
    mutation.mutate(() => recordsApi.participate(tripId, item, skipped, group));
  }
  if (query.isPending) return <p role="status">載入實際紀錄…</p>;
  if (query.isError) return <p role="alert">
    實際紀錄載入失敗。
    <button onClick={() => query.refetch()}>重試</button>
  </p>;
  const choices = [...query.data.choices.filter(c => c.member_id !== member.data?.id || !draftChoices[c.itinerary_id]), ...Object.values(draftChoices)];
  const locked = ['completed', 'archived'].includes(query.data.state);
  const summary = visitSummary(query.data.visits);
  return (
    <Card className="daily-record">
      <section aria-label="實際造訪" id="daily-record" tabIndex={-1}>
        <div className="ui-section-head">
          <h2>今日足跡</h2>
          <span className="ui-muted">{summary.places} 處地點 · {summary.visits} 次造訪</span>
        </div>
        <h3 className="ui-muted">今天一次確認</h3>
        {items.map(item => {
          const choice = choices.find(c => c.itinerary_id === item.id && c.member_id === member.data?.id);
          return (
            <div className="daily-activity" key={item.id}>
              <PlaceArt place={placeFor(null, item.location)} />
              <strong>{item.location}</strong>
              <label className="daily-skip">
                <input
                  type="checkbox"
                  aria-label={`我不去 · ${item.location}`}
                  disabled={locked || mutation.isPending}
                  checked={choice?.skipped ?? false}
                  onChange={e => participate(item.id, e.target.checked, choice?.subgroup ?? '全員')}
                />
                <span>我不去 · {item.location}</span>
              </label>
              <Disclosure summary="分組" className="daily-group">
                <label className="ui-field">
                  {`分組 · ${item.location}`}
                  <input
                    className="ui-input"
                    disabled={locked || mutation.isPending}
                    defaultValue={choice?.subgroup ?? '全員'}
                    key={choice?.subgroup ?? '全員'}
                    onBlur={e => { if (e.target.value !== (choice?.subgroup ?? '全員')) participate(item.id, choice?.skipped ?? false, e.target.value); }}
                  />
                </label>
              </Disclosure>
            </div>
          );
        })}
        {overlapWarnings(items, choices, member.data?.id ?? '').map(w => <Notice tone="warning" role="status" key={w}>{w}，請確認本人參與安排。</Notice>)}
        <Button
          className="daily-confirm"
          busy={mutation.isPending}
          disabled={locked || mutation.isPending || !date}
          onClick={() => mutation.mutate(async () => {
            const n = await recordsApi.confirm(tripId, day, date);
            setNotice(`已新增 ${n} 筆造訪；重按不會重複。`);
          })}
        >確認本日造訪</Button>
        {notice && <Notice tone="success" role="status">{notice}</Notice>}
        <details className="ui-disclosure daily-manual" ref={manualForm}>
          <summary>補登臨時站</summary>
          <form
            className="daily-manual-form"
            onSubmit={e => {
              e.preventDefault();
              const stable = key ?? crypto.randomUUID();
              setKey(stable);
              mutation.mutate(async () => {
                await recordsApi.save(tripId, stable, visitDate || date, location, rating ? Number(rating) : null);
                setRating(''); setVisitDate(''); setLocation(''); setKey(null); setNotice('已加入臨時站。');
              });
            }}
          >
            <label className="ui-field">
              實際造訪日期
              <input
                className="ui-input"
                type="date"
                required
                disabled={locked}
                value={visitDate || date}
                onChange={e => setVisitDate(e.target.value)}
              />
            </label>
            <label className="ui-field">
              臨時站名稱
              <input
                className="ui-input"
                disabled={locked}
                required
                maxLength={200}
                value={location}
                onChange={e => setLocation(e.target.value)}
              />
            </label>
            <fieldset className="daily-rating" aria-label="私人評價">
              <legend>私人評價</legend>
              <label>
                <input
                  type="radio"
                  name="visit-rating"
                  disabled={locked}
                  value=""
                  checked={!rating}
                  onChange={() => setRating('')}
                />
                不評分
              </label>
              {[1, 2, 3, 4, 5].map(n => <label key={n} title={`${n} 分`}>
                <input
                  type="radio"
                  name="visit-rating"
                  aria-label={`${n} 分`}
                  disabled={locked}
                  value={n}
                  checked={rating === String(n)}
                  onChange={() => setRating(String(n))}
                />
                <Star aria-hidden="true" fill={Number(rating) >= n ? 'currentColor' : 'none'} />
                <span className="sr-only">{n} 分</span>
              </label>)}
            </fieldset>
            <Button type="submit" busy={mutation.isPending} disabled={locked || mutation.isPending || !date}>手動補登臨時站</Button>
          </form>
        </details>
        <div className="daily-visits">
          {query.data.visits.map(v => <div className="daily-visit" key={v.id}>
            <span>
              <small>{v.visit_date}</small>
              <strong>{v.location}</strong>
            </span>
            <IconButton
              label={`更正 ${v.location}`}
              disabled={locked || mutation.isPending}
              onClick={() => {
                setKey(v.id); setVisitDate(v.visit_date); setLocation(v.location); setRating(v.private_rating ? String(v.private_rating) : '');
                if (manualForm.current) {
                  manualForm.current.open = true;
                  manualForm.current.scrollIntoView({ block: 'center', behavior: 'auto' });
                  manualForm.current.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
                }
              }}
            >
              <Pencil aria-hidden="true" />
            </IconButton>
          </div>)}
        </div>
        {mutation.isError && <Notice tone="danger" role="alert">{mutation.error.message}</Notice>}
        {locked && <Notice>旅程已鎖定；原排程與足跡仍可回顧。</Notice>}
      </section>
    </Card>
  );
}
