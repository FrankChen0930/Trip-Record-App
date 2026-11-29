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
    return <header className="detail-day-summary"><h2>Day {day}・{date}</h2><p>{summary.firstTime ? `${summary.firstTime} 出發` : '今天慢慢走'} → {stay?.name || '自由安排'}</p><div className="detail-chips"><span>📍 {summary.count} 站</span><span title="僅加總已取得的 OSRM 機車／汽車路段">🚗 車程{legs ? `約 ${summary.drivingMinutes} 分` : '待估'}</span>{stay && <span>🛏 {stay.name}</span>}</div></header>;
}
