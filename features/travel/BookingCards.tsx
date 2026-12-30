import type { ReactNode } from 'react';
import { Coffee, MapPin, Plane, TrainFront } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { PlaceArt } from '@/components/scene/PlaceArt';
import { LODGING_ALLOCATION, DETAILED_TRANSPORT } from '@/lib/featureFlags';
import { durationMinutes, nights, dateDifference } from '@/lib/domain/time';
import { localTime, segmentHints, safeTravelUrl } from './selection';
import { walletCity, walletDate, walletDateTime, walletDuration, walletShortDate, walletTime } from './wallet-time';
import { LodgingSplit } from './LodgingPanel';
import { TransportRoute } from './TransportRoute';
import { transportLabel } from './transport';
import type { Flight, TravelData } from './types';
import type { Booking, Kind } from './TravelForm';
export function BookingCards({ flights, data, tripId, actions }: {
  flights: Flight[];
  data: TravelData | undefined;
  tripId: string;
  actions: (kind: Kind, row: Booking, title: string) => ReactNode;
}) {
  return <div className="travel-booking-list">
    <div className="travel-booking-grid">
      {flights.map((f, i) => {
        const dep = localTime(f.dep_local, f.dep_tz), arr = localTime(f.arr_local, f.arr_tz);
        const following = flights.slice(i + 1).find(next => next.dep_airport === f.arr_airport && data?.passengers.some(p => p.segment_id === f.id && data.passengers.some(q => q.segment_id === next.id && q.member_id === p.member_id)));
        let hints: string[] = [], minutes: number | null = null;
        try {
          hints = segmentHints(dep, arr, following ? localTime(following.dep_local, following.dep_tz) : undefined);
          minutes = durationMinutes(dep, arr);
        }
        catch {
          hints = ['時間資料需核對'];
        }
        const days = dateDifference(f.dep_local.slice(0, 10), f.arr_local.slice(0, 10));
        return <Card key={f.id} id={`booking-flight-${f.id}`} tabIndex={-1} className="travel-boarding" style={{overflow:'visible'}}>
          <div className="travel-booking-head">
            <h3 aria-label={`${f.flight_no ?? '航班'} ${f.dep_airport ?? ''} → ${f.arr_airport ?? ''}`}>
              {f.flight_no ?? '航班'}
            </h3>
            <span className="travel-date-chip">{walletDate(f.dep_local)} · {minutes === null ? '飛行時間待核對' : `飛行 ${walletDuration(minutes)}`}</span>
          </div>
          <div className="travel-airports" title={`${f.dep_local} ${f.dep_tz} → ${f.arr_local} ${f.arr_tz}`}>
            <div>
              <strong>
                {f.dep_airport ?? '出發'}
              </strong>
              {f.dep_terminal && <small className="travel-terminal">T{f.dep_terminal}</small>}
              <b>
                {walletTime(f.dep_local)}
              </b>
              <small>
                {walletCity(f.dep_tz)}
              </small>
            </div>
            <span className="travel-flight-path">
              <Plane aria-hidden="true" />
            </span>
            <div>
              <strong>
                {f.arr_airport ?? '抵達'}
              </strong>
              {f.arr_terminal && <small className="travel-terminal">T{f.arr_terminal}</small>}
              <b>
                {walletTime(f.arr_local)}
                {days > 0 && <small>+{days} 天</small>}
              </b>
              <small>
                {walletCity(f.arr_tz)}
              </small>
            </div>
          </div>
          {hints.map(h => <p className="travel-hint" key={h}>
            {h}
          </p>)}
          {actions('flight', f, f.flight_no ?? '航班')}
        </Card>;
      })}
    </div>
    <div className="travel-booking-grid">
      {data?.stays.map(s => <Card key={s.id} id={`booking-lodging-${s.id}`} tabIndex={-1} className="travel-stay" style={{overflow:'visible'}}>
        <div className="travel-stay-head">
          <PlaceArt place="stay" />
          <div>
            <h3 aria-label={`🏨 ${s.name}`}>
              {s.name}
            </h3>
            <p>
              {s.address}
            </p>
          </div>
        </div>
        <div className="travel-date-blocks" title={`${s.check_in_local} → ${s.check_out_local} ${s.tz}`}>
          <div>
            <span>入住</span>
            <b>
              {walletShortDate(s.check_in_local)}
            </b>
            <span>
              {`${walletDate(s.check_in_local).slice(5)} ${walletTime(s.check_in_local)} ${walletCity(s.tz)}`}
            </span>
          </div>
          <span className="ui-chip">{nights(s.check_in_local.slice(0, 10), s.check_out_local.slice(0, 10))} 晚</span>
          <div>
            <span>退房</span>
            <b>
              {walletShortDate(s.check_out_local)}
            </b>
            <span>
              {`${walletDate(s.check_out_local).slice(5)} ${walletTime(s.check_out_local)} ${walletCity(s.tz)}`}
            </span>
          </div>
        </div>
        <div className="travel-stay-extras">
          <span>
            <Coffee aria-hidden="true" size={18} />
            {s.breakfast ? '含早餐' : '早餐未包含'}
          </span>
          {safeTravelUrl(s.map_url) && <a
            className="ui-btn ui-btn-secondary"
            href={safeTravelUrl(s.map_url)!}
            target="_blank"
            rel="noreferrer"
          ><MapPin aria-hidden="true" size={18} />開啟住宿地圖</a>}
        </div>
        {LODGING_ALLOCATION && <LodgingSplit stay={s} guests={data.guests} tripId={tripId} />}
        {actions('stay', s, s.name)}
      </Card>)}
    </div>
    <div className="travel-booking-grid">
      {data?.transports.map(t => <Card key={t.id} style={{overflow:'visible'}}>
        <h3 className="travel-route-title"><TrainFront aria-hidden="true" />{transportLabel(t.mode)} {t.from_station} → {t.to_station}</h3>
        <div className="travel-route">
          <span>
            <small>起點</small>
            <b>
              {t.from_station ?? '起站未定'}
            </b>
          </span>
          <i />
          <span>
            <small>終點</small>
            <b>
              {t.to_station ?? '迄站未定'}
            </b>
          </span>
        </div>
        <p title={`${t.dep_local ?? ''} ${t.dep_tz ?? ''}`}>
          {t.dep_local ? walletDateTime(t.dep_local, t.dep_tz) : '時間未定'}
        </p>
        <p>
          {t.detailed ? '各路段時間來源見明細' : t.status === 'verified' ? `已查證 ${t.verified_on}` : t.status === 'timetable' ? '時刻表' : '估計'}
        </p>
        {DETAILED_TRANSPORT && <TransportRoute transport={t} />}
        {actions('transport', t, t.route_no ?? '交通')}
      </Card>)}
    </div>
  </div>;
}
