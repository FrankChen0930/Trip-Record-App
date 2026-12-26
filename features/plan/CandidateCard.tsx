'use client';
import { useRef, useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { Ban, GripVertical, Heart, Lock, Meh, Plus, Star, ThumbsDown } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Avatar, Disclosure } from '@/components/ui/pieces';
import { PlaceArt } from '@/components/scene/PlaceArt';
import { placeFor } from '@/lib/scene';
import type { BucketItem } from '@/lib/types';
import { useSessionMutation } from '@/features/auth/useSessionMutation';
import CandidateSources from '@/features/import/CandidateSources';
import { RECYCLE_BIN } from '@/lib/featureFlags';
import type { PretripBundle } from './pretripApi';
import { candidateCategories, placementCount, preferences, voteTally } from './pretrip';
const voteIcons = [Star, Heart, Meh, ThumbsDown, Ban];
type Props = {
  candidate: BucketItem;
  data: PretripBundle;
  myId: string | null;
  planId: string | null;
  tripId: string;
  currency: string;
  writable: boolean;
  busy: boolean;
  official: boolean;
  run: (action: string, payload: Record<string, unknown>) => Promise<unknown>;
  onPlace: () => void;
};
export default function CandidateCard({ candidate: c, data, myId, planId, tripId, currency, writable, busy, official, run, onPlace }: Props) {
  const mine = data.votes.find(v => v.candidate_id === c.id && v.member_id === myId)?.preference ?? null;
  const [optimistic, setOptimistic] = useState<{
    value: number | null;
  } | null>(null);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const vote = useSessionMutation({
    mutationFn: (preference: number | null) => run('vote', { candidateId: c.id, preference }),
    onMutate: preference => { setOptimistic({ value: preference }); setError(''); },
    onError: () => { setOptimistic(null); setError('投票失敗，已恢復原本意見，請重試。'); },
    onSuccess: () => setOptimistic(null),
    onSettled: () => { submitting.current = false; },
  });
  const choice = optimistic ? optimistic.value : mine;
  const votes = optimistic && myId
    ? [...data.votes.filter(v => !(v.candidate_id === c.id && v.member_id === myId)), ...(choice === null ? [] : [{ candidate_id: c.id, member_id: myId, preference: choice }])]
    : data.votes;
  const tally = voteTally(votes, c.id, data.eligible.map(m => m.member_id));
  const count = placementCount(data.items, c.id, planId);
  const note = data.notes.find(n => n.candidate_id === c.id);
  const { setNodeRef, attributes, listeners } = useDraggable({
    id: `pretrip-${c.id}`, data: { type: 'PretripCandidate', item: c }, disabled: !writable || busy || !official,
  });
  const choose = (value: number | null) => {
    if (!writable || submitting.current)
      return;
    submitting.current = true;
    vote.mutate(value);
  };
  return (<Card data-testid={`candidate-${c.id}`} className="plan-candidate">
    <div className="plan-candidate-head">
      <PlaceArt place={placeFor(c.category, c.title)} />
      <div className="min-w-0 flex-1">
        <span className="plan-category">{candidateCategories[c.category as keyof typeof candidateCategories] ?? '景點'}</span>
        <h4>{c.title}</h4>
        <p className="ui-muted plan-candidate-address" title={c.address || undefined}>{c.address || '地址未定'}</p>
        <div className="plan-candidate-meta">
          <strong className="ui-num">{c.price == null ? '價格未定' : c.price === 0 ? '免費' : `${c.price_currency ?? currency} ${c.price.toLocaleString('zh-TW')}`}</strong>
          <span className="plan-status" aria-label={count ? `已安排 ${count} 次` : '待討論'}>{count ? `已排 ${count} 次` : '待討論'}{count > 0 && <span className="sr-only">已安排 {count} 次</span>}</span>
        </div>

      </div>
      <button
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        disabled={!writable || busy || !official}
        aria-label={`拖曳安排 ${c.title}`}
        className="ui-icon-btn plan-grip"
      >
        <GripVertical aria-hidden="true" />
      </button>
    </div>
    <div aria-label="投票摘要" className="plan-vote-summary">
      <p className="ui-muted">已投 {tally.replied}／{tally.total} · 未投票 {tally.missing.length}</p>
      <div className="plan-vote-bar" aria-hidden="true">
        {preferences.map((p, i) => <span key={p.value} data-level={i} style={{ flex: tally.counts[i] }} />)}
      </div>
    </div>
    <div className="plan-my-vote-label">
      <span>我的意見：{choice === null ? '我還沒投' : preferences.find(p => p.value === choice)?.label}</span>
      <button type="button" disabled={!writable || vote.isPending || choice === null} onClick={() => choose(null)}>撤回</button>
    </div>
    <div role="radiogroup" aria-label={`${c.title} 我的意見`} aria-busy={vote.isPending} className="plan-vote-buttons">
      {preferences.map((p, i) => {
        const Icon = voteIcons[i];
        return (<button
          key={p.value}
          type="button"
          role="radio"
          aria-label={p.label}
          aria-checked={choice === p.value}
          disabled={!writable || vote.isPending}
          data-level={i}
          onKeyDown={event => {
            const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
            if (!delta) return;
            event.preventDefault();
            const index = (i + delta + preferences.length) % preferences.length;
            const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
            buttons?.[index]?.focus();
            choose(preferences[index].value);
          }}
          onClick={() => choose(choice === p.value ? null : p.value)}
        >
          <Icon aria-hidden="true" />
          <span>{p.value === -3 ? <><span>不希望</span><span>安排</span></> : p.label}</span>
        </button>);
      })}
    </div>
    {error && <p role="alert">{error}</p>}
    <Button
      icon={<Plus aria-hidden="true" />}
      aria-label="安排至此方案：排入"
      className="w-full"
      disabled={!writable || busy || !planId}
      onClick={onPlace}
    >排入</Button>
    <Disclosure summary="更多">
      <div className="plan-vote-levels">
        {preferences.map((p, i) => (<div key={p.value} data-level={i} data-empty={tally.counts[i] === 0}>
          <span aria-label={`${p.label} ${tally.counts[i]}`}>{p.value === -3 ? '不安排' : p.label} {tally.counts[i]}</span>
        </div>))}
      </div>
    <div className="plan-voter-row">
      {preferences.map((p, i) => (
        <span key={p.value} className="plan-voter-group" data-level={i}>
          <span className="sr-only">{p.label}：</span>
          {data.eligible.filter(m => votes.some(v => v.candidate_id === c.id && v.member_id === m.member_id && v.preference === p.value)).map(m => (
            <Avatar key={m.member_id} id={m.member_id} name={m.nickname} size={22} labelled />
          ))}
        </span>
      ))}
      {tally.missing.length > 0 && (
        <span
          className="plan-missing"
          aria-label={`尚未回覆：${data.eligible.filter(m => tally.missing.includes(m.member_id)).map(m => m.nickname).join('、')}`}
        >
          <span>還沒投：</span>
          {data.eligible.filter(m => tally.missing.includes(m.member_id)).map(m => <Avatar key={m.member_id} id={m.member_id} name={m.nickname} size={22} labelled />)}
        </span>
      )}
    </div>

      {c.note && <p>{c.note}</p>}
      {note?.note && <p>
        <Lock aria-hidden="true" size={14} />
        我的私人備註：{note.note}</p>}
      {note?.source_url && <p>我的私人來源：{note.source_url}</p>}
      <CandidateSources tripId={tripId} candidateId={c.id} />
      <fieldset disabled={!writable || busy} className="space-y-2">
        {data.lists.map(l => <label key={l.id} className="plan-check">
          <input
            type="checkbox"
            checked={data.links.some(x => x.list_id === l.id && x.candidate_id === c.id)}
            onChange={e => { void run(e.target.checked ? 'list_add' : 'list_remove', { candidateId: c.id, listId: l.id }).catch(() => { }); }}
          />
          {l.name}</label>)}
        {RECYCLE_BIN && <Button
          variant="danger"
          aria-label={`刪除候選 ${c.title}：移至回收桶`}
          onClick={() => { void run('recycle_candidate', { id: c.id }).catch(() => { }); }}
        >移至回收桶</Button>}
      </fieldset>
    </Disclosure>
  </Card>);
}
