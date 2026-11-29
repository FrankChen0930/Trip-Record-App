import type { HomeLayoutProps } from './types';
import { getTripStatus } from '../tripStats';

export function HomeStats({ totals, photos, featured, today, countdown = false }: Pick<HomeLayoutProps, 'totals' | 'photos' | 'featured' | 'today'> & { countdown?: boolean }) {
  const stats = [[totals.trips, '趟旅程'], [totals.days, '天在路上'],
    countdown ? [featured ? getTripStatus(featured, today).label : '等待下一站', '精選旅程'] : [photos, '張照片']];
  return <dl className="home-stats">{stats.map(([value, label]) => <div key={label}>
    <dt>{label}</dt><dd>{value}</dd>
  </div>)}</dl>;
}
