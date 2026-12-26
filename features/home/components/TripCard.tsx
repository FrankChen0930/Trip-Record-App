'use client';
import { useCoverUrl } from '@/features/trips/hooks/useCoverUrl';
import { useState, type CSSProperties } from 'react';
import { TransitionLink } from '@/features/transitions/TransitionLink';
import Image from 'next/image';
import { CalendarDays, ArrowUpRight } from 'lucide-react';
import { Landscape } from '@/components/scene/Landscape';
import { sceneFor } from '@/lib/scene';
import type { Trip } from '@/lib/types';
import { getTripStatus, postcardRotation } from '../tripStats';
import { TripActions } from './TripActions';
import type { HomeLayoutProps } from './types';
export function TripCover({ trip, status }: { trip: Trip; status?: ReturnType<typeof getTripStatus>; }) {
  const coverUrl = useCoverUrl(trip.cover_url);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  // 只有被點擊的封面會在快照期間取得共用轉場名稱。
  return <div className="home-trip-cover" data-trip-cover={trip.id}>
    <Landscape scene={sceneFor(trip.name)} />
    {coverUrl && brokenUrl !== coverUrl && <Image
        src={coverUrl}
        alt=""
        fill
        unoptimized
        sizes="(min-width: 1024px) 400px, 100vw"
        onError={() => setBrokenUrl(coverUrl)}
      />}
    {status && <span className={`trip-badge home-cover-status trip-badge-${status.type}`}>{status.type === 'past' ? '已結束' : status.label}</span>}
  </div>;
}
export function TripCard({ trip, layout, wide, ...props }: HomeLayoutProps & {
  trip: Trip; layout: 'sky' | 'postcard' | 'aurora'; wide?: boolean;
}) {
  const status = getTripStatus(trip, props.today);
  const group = props.groups.find(group => group.id === trip.group_id);
  return <div
    ref={node => props.registerTrip(trip.id, node)}
    data-trip-card={trip.id}
    className={`home-trip home-trip-${layout} ${wide ? 'home-trip-wide' : ''}`}
    style={{ '--postcard-rotation': `${postcardRotation(trip.id)}deg` } as CSSProperties}
  >
    {layout === 'postcard' && <span className="home-tape" aria-hidden="true" />}
    <TransitionLink href={`/trip/${trip.id}`} className="home-trip-link">
      <TripCover trip={trip} status={status} />
      <div className="home-trip-meta">
        <h2>{trip.name}</h2>
        <p className="home-trip-dates">
          <CalendarDays size={16} aria-hidden="true" />
          {trip.start_date.replaceAll('-', '/')}
          –
          {trip.end_date ? trip.end_date.slice(0, 4) === trip.start_date.slice(0, 4) ? trip.end_date.slice(5).replace('-', '/') : trip.end_date.replaceAll('-', '/') : '持續旅行中'}
        </p>
        {group && <span className="group-tag" >{group.icon} {group.name}</span>}
        {status.type === 'active' && <span className="home-see-today">
          看今天
          <ArrowUpRight size={18} aria-hidden="true" />
        </span>}
      </div>
    </TransitionLink>
    <TripActions trip={trip} onEdit={props.onEdit} onDelete={props.onDelete} />
  </div>;
}
