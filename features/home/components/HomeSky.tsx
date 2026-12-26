'use client';

import dynamic from 'next/dynamic';
import { TransitionLink } from '@/features/transitions/TransitionLink';
import { TripCard } from './TripCard';
import { HomeStats } from './HomeStats';
import { useDesktopHome } from '../useDesktopHome';
import { getTripStatus } from '../tripStats';
import type { HomeLayoutProps } from './types';

const TripMap = dynamic(() => import('@/features/map/components/TripMap'), { ssr: false });

export function HomeSky(props: HomeLayoutProps) {
  const desktop = useDesktopHome();
  const ongoing = props.trips.some(trip => !['completed', 'archived'].includes(trip.manual_lifecycle ?? trip.lifecycle ?? '') && getTripStatus(trip, props.today).type === 'active');
  return <main className="home-layout home-sky">
    <aside className="home-sky-intro">
      <p className="home-eyebrow">{props.greeting} ☀ 今天也適合出門</p>
      <h1 className="home-title">{ongoing ? <>今天，<br /><em>在路上</em></> : <>下一段路，<br /><em>快要出發了</em></>}</h1>
      {props.featured && !ongoing && <TransitionLink href={`/trip/${props.featured.id}`} className="home-featured-summary">
        <span className="home-eyebrow">精選旅程</span>
        <h2>{props.featured.name}</h2>
        <p>{props.featured.start_date} — {props.featured.end_date || '持續旅行中'}</p>
        <strong>{getTripStatus(props.featured, props.today).label}</strong>
      </TransitionLink>}
      <HomeStats {...props} />
      {desktop && !ongoing && props.points.length > 0 && <section className="home-map-card">
        <h2>一路留下的足跡</h2>
        <div className="isolate relative h-64 overflow-hidden rounded-xl">
          <TripMap points={props.points} fitKey={JSON.stringify(props.points)} minHeight={256} />
        </div>
      </section>}
    </aside>
    <section className="home-trip-section" aria-label="我的旅程">
      {props.controls}
      {props.trips.length === 0 ? props.emptyState : <div className="home-sky-grid">
        {props.featured && <TripCard {...props} trip={props.featured} layout="sky" wide />}
        {props.trips.filter(trip => trip.id !== props.featured?.id).map(trip => <TripCard key={trip.id} {...props} trip={trip} layout="sky" />)}
      </div>}
    </section>
  </main>;
}
