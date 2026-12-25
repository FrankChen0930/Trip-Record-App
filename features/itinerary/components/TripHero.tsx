import { AI_IMPORT } from '@/lib/featureFlags';
import { useCoverUrl } from '@/features/trips/hooks/useCoverUrl';
import type { Group, Trip } from '@/lib/types';
import { TransitionLink } from '@/features/transitions/TransitionLink';
import { tripProgress } from '../detail';
export default function TripHero({ trip, group }: {
    trip: Trip | null | undefined;
    group?: Group;
}) {
    const coverUrl = useCoverUrl(trip?.cover_url);
    const progress = trip?.start_date ? tripProgress(trip.start_date, trip.end_date) : null;
    return <header className="detail-hero">
    {/* 保留 Phase 3 封面 morph 的目標類別。 */}
    <img src={coverUrl || undefined} alt="" className="trip-detail-cover"/>
    <div className="detail-hero-shade"/>
    <div className="detail-hero-inner">
      <div><h1>{trip?.name || '行程細節'}</h1><p>{trip?.start_date} — {trip?.end_date || trip?.start_date}・{progress?.total ?? 1} 天{group && `・${group.icon} ${group.name}`}</p></div>
      <div className="detail-progress">{progress && <><span>{progress.label}</span><div className="detail-progress-track" role="progressbar" aria-label="旅程進度" aria-valuenow={Math.round(progress.percent)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${progress.percent}%` }}/></div></>}
        <nav aria-label="旅程快速連結">{[['plan', '規劃'], ['expense', '支出'], ['photos', '照片'], ['memo', '注意事項'], ['journal', '日記']].map(([route, label]) => <TransitionLink key={route} href={`/trip/${trip?.id}/${route}`}>{label}</TransitionLink>)}{AI_IMPORT && <TransitionLink href={`/trip/${trip?.id}/import`}>AI 匯入</TransitionLink>}</nav>
      </div>
    </div>
  </header>;
}
