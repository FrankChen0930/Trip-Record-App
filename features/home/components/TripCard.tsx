'use client';

import { useState, type CSSProperties } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import type { Trip } from '@/lib/types';
import { getTripStatus, postcardRotation } from '../tripStats';
import { TripActions } from './TripActions';
import type { HomeLayoutProps } from './types';

export function TripCover({ trip }: { trip: Trip }) {
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  // Phase 3 可將預留變數接到 view-transition-name；本階段仍使用普通連結。
  return <div className="home-trip-cover" data-trip-cover={trip.id} style={{ '--trip-cover-transition': `trip-cover-${trip.id}` } as CSSProperties}>
    {trip.cover_url && brokenUrl !== trip.cover_url
      ? <Image src={trip.cover_url} alt="" fill unoptimized sizes="(min-width: 1024px) 400px, 100vw" onError={() => setBrokenUrl(trip.cover_url)} />
      : <div className="home-cover-fallback"><span aria-hidden="true">✦</span><span>下一段風景，等你記錄</span></div>}
  </div>;
}

export function TripCard({ trip, layout, wide, ...props }: HomeLayoutProps & {
  trip: Trip; layout: 'sky' | 'postcard' | 'aurora'; wide?: boolean;
}) {
  const status = getTripStatus(trip, props.today);
  const group = props.groups.find(group => group.id === trip.group_id);
  return <div ref={node => props.registerTrip(trip.id, node)} data-trip-card={trip.id}
    className={`home-trip home-trip-${layout} ${wide ? 'home-trip-wide' : ''}`}
    style={{ '--postcard-rotation': `${postcardRotation(trip.id)}deg` } as CSSProperties}>
    {layout === 'postcard' && <span className="home-tape" aria-hidden="true" />}
    <Link href={`/trip/${trip.id}`} className="home-trip-link">
      <TripCover trip={trip} />
      <div className="home-trip-meta">
        <span className={`trip-badge trip-badge-${status.type}`}>{status.label}</span>
        <h2>{trip.name}</h2>
        <p>{trip.start_date} — {trip.end_date || '持續旅行中'}</p>
        {group && <span className="group-tag" style={{ backgroundColor: `${group.color}18`, color: `color-mix(in srgb, ${group.color} 65%, var(--color-ink))` }}>{group.icon} {group.name}</span>}
      </div>
    </Link>
    <TripActions trip={trip} onEdit={props.onEdit} onDelete={props.onDelete} />
  </div>;
}
