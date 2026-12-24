import { HomeStats } from './HomeStats';
import { TripCard } from './TripCard';
import type { HomeLayoutProps } from './types';

export function HomePostcard(props: HomeLayoutProps) {
  return <main className="home-layout home-postcard">
    <header className="home-theme-header">
      <div><p className="home-eyebrow">把回憶寄給未來的自己</p><h1 className="home-title">我們去過的<br /><em>好地方</em></h1><p>每一張都是一段路。點一張，回到那幾天。</p></div>
      <HomeStats {...props} />
    </header>
    {props.controls}
    {props.trips.length === 0 && props.emptyState}
    <section className="home-postcard-grid" aria-label="旅程明信片">
      {props.trips.map(trip => <TripCard key={trip.id} {...props} trip={trip} layout="postcard" />)}
      <button type="button" className="home-new-postcard" onClick={props.onCreate} disabled={!props.canCreateTrip}><span aria-hidden="true">＋</span>寫一張新的明信片</button>
    </section>
  </main>;
}
