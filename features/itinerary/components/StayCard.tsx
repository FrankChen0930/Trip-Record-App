import type { TripAccommodation } from '@/lib/types';
export default function StayCard({ stay }: {
    stay: TripAccommodation;
}) {
    return <section className="detail-stay" aria-label="今晚住宿"><small>🛏 今晚住宿</small><h3>{stay.name}</h3><div className="detail-chips">{stay.check_in && <span>入住 {stay.check_in.slice(0, 5)}</span>}{stay.check_out && <span>退房 {stay.check_out.slice(0, 5)}</span>}</div>{stay.note && <p>{stay.note}</p>}<div className="detail-actions">{stay.map_url && <a href={stay.map_url} target="_blank" rel="noopener noreferrer">地圖導航</a>}{stay.booking_url && <a href={stay.booking_url} target="_blank" rel="noopener noreferrer" className="detail-booking">訂房資訊</a>}</div></section>;
}
