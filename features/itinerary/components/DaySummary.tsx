import { MapPin, Car, BedDouble } from 'lucide-react';
import type { ItineraryItem, TripAccommodation } from '@/lib/types';
import type { TravelLeg } from '@/features/map/hooks/useOsrmRoute';
import { summarizeDay } from '../detail';
export default function DaySummary({ day, date, items, legs, stay }: {
  day: number;
  date: string;
  items: ItineraryItem[];
  legs?: Record<string, TravelLeg>;
  stay?: TripAccommodation;
}) {
  const summary = summarizeDay(items, legs);
  return <header className="detail-day-summary">
    <h2>Day {day} · {date}</h2>
    <p>{summary.firstTime ? `${summary.firstTime} 出發` : '今天慢慢走'} → {stay?.name || '自由安排'}</p>
    <div className="detail-chips">
      <span>
        <MapPin size={15} aria-hidden="true" />
        {summary.count}
        站
      </span>
      {summary.drivingMinutes > 0 && <span title="僅加總已取得的 OSRM 機車／汽車路段">
        <Car size={15} aria-hidden="true" />
        車程
        {`約 ${summary.drivingMinutes} 分`}
      </span>}
      {stay && <span>
        <BedDouble size={15} aria-hidden="true" />
        {stay.name}
      </span>}
    </div>
  </header>;
}
