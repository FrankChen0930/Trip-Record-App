'use client';
import { useState } from 'react';
import { PlaceArt } from '@/components/scene/PlaceArt';
import { Button } from '@/components/ui/Button';
import { placeFor } from '@/lib/scene';
import { comparisonMoney, differentPlanTime } from './comparisonDisplay';
import { comparisonCosts } from './comparisonCosts';
import type { PretripBundle } from './pretripApi';
export default function PlanComparison({ data, official, currency, disabled, onApply }: {
  data: PretripBundle;
  official?: string | null;
  currency: string;
  disabled: boolean;
  onApply: (id: string, name: string) => void;
}) {
  const [tab, setTab] = useState(data.plans.find(p => p.id !== official)?.id ?? data.plans[0]?.id);
  const must = new Set(data.votes.filter(v => v.preference === 3 && data.candidates.some(c => c.id === v.candidate_id) && data.eligible.some(m => m.member_id === v.member_id)).map(v => v.candidate_id));
  return (<div className="plan-comparison">
    <p className="plan-shared-note">航班、住宿、票券與已付支出共用，切換不會重複</p>
    <div className="ui-segment plan-compare-tabs" role="tablist" aria-label="比較的方案">
      {data.plans.map(p => <button key={p.id} role="tab" aria-selected={tab === p.id} onClick={() => setTab(p.id)}>{p.name}</button>)}
    </div>
    <div className="plan-compare-columns">
      {data.plans.map(p => {
        const items = data.items.filter(i => i.plan_id === p.id).sort((a, b) => a.day - b.day || (a.start_time ?? '99').localeCompare(b.start_time ?? '99'));
        const costs = comparisonCosts(items, data.candidates, currency);
        const days = [...new Set(items.map(i => i.day))];
        const included = new Set(items.map(i => i.candidate_id));
        return (<section key={p.id} className="plan-compare-column" data-current={tab === p.id} aria-label={`${p.name} 方案比較`}>
          <h3>{p.name} {p.id === official && <span className="plan-status">★ 正式</span>}</h3>
          <p>{days.length} 天 · {items.length} 站</p>
          <div className="plan-costs">
            {costs.totals.map(total => <strong className="ui-num" key={total.currency}>預估 {comparisonMoney(total.currency, total.amount)}</strong>)}
            {costs.unknown && <span className="ui-muted">部分價格未定</span>}</div>
          {must.size > 0 && <p>必去覆蓋 {Array.from(must).filter(id => included.has(id)).length}／{must.size}</p>}
          {days.map(day => (<div key={day} className="plan-route">
            <h4>Day {day}</h4>
            {items.filter(i => i.day === day).map(i => {
              const c = data.candidates.find(c => c.id === i.candidate_id);
              const timeDifference = differentPlanTime(i, data.items, official);
              const unique = i.candidate_id && !data.items.some(other => other.plan_id !== p.id && other.candidate_id === i.candidate_id);
              return <div key={i.id} className="plan-timeline-stop">
                <PlaceArt place={placeFor(c?.category, i.location)} />
                <div>
                  <span className="ui-muted">{i.start_time?.slice(0, 5) || '時間未定'}</span>
                  <p>{i.location}</p>
                  {unique && <span className="plan-category">只在此方案</span>}
                  {timeDifference && <span className="plan-category">{timeDifference}</span>}</div>
              </div>;
            })}
          </div>))}
          {!items.length && <p className="ui-muted">還沒有安排，先加入想去的地點。</p>}
          <Button
            variant={p.id === official ? 'ghost' : 'primary'}
            className={p.id === official ? 'plan-current-plan' : undefined}
            aria-label={`選用 ${p.name}`}
            disabled={disabled || p.id === official}
            onClick={() => onApply(p.id, p.name)}
          >{p.id === official ? '目前使用中' : `選用 ${p.name}`}</Button>
        </section>);
      })}
    </div>
  </div>);
}
