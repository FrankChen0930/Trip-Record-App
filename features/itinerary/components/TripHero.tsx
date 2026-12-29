'use client';
import { experienceNow } from '@/lib/uiux-clock';

import Link from 'next/link';
import { useState } from 'react';
import { useCoverUrl } from '@/features/trips/hooks/useCoverUrl';
import { Landscape } from '@/components/scene/Landscape';
import { AvatarStack } from '@/components/ui';
import { sceneFor } from '@/lib/scene';
import type { Group, Trip } from '@/lib/types';
import { tripProgress } from '../detail';
export default function TripHero({ tripId, trip, group, people = [], timeZone }: {
  tripId: string;
  trip: Trip | null | undefined;
  group?: Group;
  people?: { id: string; name: string; }[];
  timeZone?: string;
}) {
  const coverUrl = useCoverUrl(trip?.cover_url);
  const [broken, setBroken] = useState<string | null>(null);
  const progress = trip?.start_date ? tripProgress(trip.start_date, trip.end_date, experienceNow(), timeZone) : null;
  return (
    <header className="detail-hero">
      <div className="trip-detail-cover">
        <Landscape scene={sceneFor(trip?.name)} />
        {coverUrl && broken !== coverUrl && <img src={coverUrl} alt="" onError={() => setBroken(coverUrl)} />}
      </div>
      <div className="detail-hero-shade" />
      <div className="detail-hero-inner">
        <div className="detail-hero-caption">
          <h1>{trip?.name || '行程細節'}</h1>
          <p>
            {trip?.start_date.replaceAll('-', '/')}
            –
            {trip?.end_date?.slice(5).replace('-', '/') || trip?.start_date?.slice(5).replace('-', '/')}
            ・
            {progress?.total ?? 1}
            天
            {group && `・${group.icon} ${group.name}`}
          </p>
          <div className="detail-companions">
            <Link href={`/trip/${tripId}/mates`} className="detail-mates-entry" aria-label={`旅伴管理 · ${people.length} 位旅伴`}>
              <AvatarStack people={people} size={28} max={4} />
              <span>{people.length ? `${people.length} 位旅伴` : '旅伴管理'}</span>
            </Link>
            {progress && <span>{progress.label}</span>}
          </div>
          {progress && <div
            className="detail-progress-track"
            role="progressbar"
            aria-label="旅程進度"
            aria-valuenow={Math.round(progress.percent)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <i style={{ width: `${progress.percent}%` }} />
          </div>}
        </div>
      </div>
    </header>
  );
}
