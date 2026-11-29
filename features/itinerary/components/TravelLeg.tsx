import type { TravelLeg as Leg } from '@/features/map/hooks/useOsrmRoute';
import { transportEmoji } from '../detail';
export default function TravelLeg({ leg }: {
    leg: Leg;
}) {
    return <div className="detail-leg"><span title="從上一個定位點出發的 OSRM 預估時間">{transportEmoji[leg.transport] || '🚏'} {leg.transport === '步行' ? '步行' : '車程'} {leg.durationMin} 分・{leg.distanceKm} km</span></div>;
}
