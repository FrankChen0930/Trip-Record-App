import type { Transport } from './types';
import { routeSummary, transportLabel } from './transport';
export function TransportRoute({ transport: t }: {
  transport: Transport;
}) {
  if (!t.detailed)
    return t.minutes == null ? null : <p>{t.minutes} 分鐘</p>;
  const summary = routeSummary(t.legs ?? []);
  return <details aria-label="交通路線明細" className="ui-disclosure mt-3">
    <summary>總時間 {summary.minutes === null ? '未定' : `${summary.minutes} 分鐘`} · {summary.transfers} 次轉乘</summary>
    <ol className="travel-route-nodes space-y-3 mt-3">
      {t.legs?.map((l, i) => <li key={i}>
        <p>{i + 1}. {transportLabel(l.mode)} · {l.minutes === null ? '時間未定' : `${l.minutes} 分鐘`}</p>
        <p>{l.from} → {l.to}</p>
        <p>
          {[l.operator, l.route, l.service, l.platform && `月台 ${l.platform}`, l.exit && `出口 ${l.exit}`].filter(Boolean).join(' · ')}
        </p>
        <small>
          {l.timing === 'timetable' ? '時刻表' : l.timing === 'estimate' ? '估計' : '時間來源未知'}
          {l.verifiedOn ? ` · 查證日期 ${l.verifiedOn}` : ' · 尚未查證'}
        </small>
      </li>)}
    </ol>
  </details>;
}
