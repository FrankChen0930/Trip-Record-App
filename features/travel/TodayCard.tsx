'use client';
import { experienceNow } from '@/lib/uiux-clock';

import { DESTINATIONS } from '@/lib/featureFlags';
import { useDestinations } from '@/features/destinations/hooks';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bubble, Disclosure } from '@/components/ui';
import { Landscape } from '@/components/scene/Landscape';
import { PlaceArt } from '@/components/scene/PlaceArt';
import { sceneFor, placeFor } from '@/lib/scene';
import { Ticket, BedDouble, TrainFront, Navigation } from 'lucide-react';
import '@/features/itinerary/components/today.css';
import { Button } from '@/components/ui/Button';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';
import type { Trip, ItineraryItem } from '@/lib/types';
import { todayWallet, tonightStays, localDate, instant, safeTravelUrl } from './selection';
import { fixedItineraryZone, itineraryTodayDay, todayStatus, todayTransportLabel } from './today-status';
import { useTravel } from './hooks';
import { isTimeZone } from '@/lib/domain/time';
import { categories, type Wallet } from './types';
import { TravelDetails } from './TravelDetails';
import { timeLabel } from './time-label';
import './travel.css';
export const categoryIcons = { flight: '✈️', lodging: '🏨', transport: '🚆', ticket: '🎟️', experience: '✨', restaurant: '🍴', rental: '🚗', internet: '📶', insurance: '🛡️', other: '📎' };
export function TodayCard({ trip, items, home = false, itemsState = 'ready', onSelectDay }: { trip: Trip; items: ItineraryItem[]; home?: boolean; itemsState?: 'loading' | 'error' | 'ready'; onSelectDay?: (day: number) => void }) {
  const destination = useDestinations(trip.id);
  const query = useTravel(trip.id);
  const { myId } = useCurrentMember();
  const [opened, setOpened] = useState<Wallet | null>(null);
  const [now, setNow] = useState(() => experienceNow());
  useEffect(() => {
    const timer = setInterval(() => setNow(experienceNow()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const data = query.data;
  const sortedFlights = [...(data?.flights ?? [])].sort((a, b) => instant(a.dep_local, a.dep_tz) - instant(b.dep_local, b.dep_tz));
  const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const declaredStart = 'start_timezone' in trip ? String(trip.start_timezone) : '';
  const declaredEnd = 'end_timezone' in trip ? String(trip.end_timezone) : '';
  const startZone = isTimeZone(declaredStart) ? declaredStart : sortedFlights[0]?.dep_tz ?? 'Asia/Taipei';
  const endZone = isTimeZone(declaredEnd) ? declaredEnd : sortedFlights.at(-1)?.arr_tz ?? startZone;
  const manual = 'manual_lifecycle' in trip ? trip.manual_lifecycle : null;
  const lifecycle = manual ?? ('lifecycle' in trip ? trip.lifecycle : null);
  const locked = lifecycle === 'completed' || lifecycle === 'archived';
  const ongoing = !locked && localDate(now, startZone) >= trip.start_date && localDate(now, endZone) <= (trip.end_date ?? trip.start_date);
  const tickets = data ? todayWallet(data.wallet, data.holders, myId ?? '', now) : [];
  if (!ongoing && (!home || !tickets.length)) return home ? null : <section className="today-board today-before ui-panel">
    <PlaceArt place="sea" />
    <div>
      <h2>今天</h2>
      <p>{localDate(now, startZone) < trip.start_date ? `${Math.max(0, Math.round((Date.parse(trip.start_date) - Date.parse(localDate(now, startZone))) / 86400000))} 天後出發` : '旅程已結束，回味沿途風景'}</p>
      <Link className="ui-btn ui-btn-soft" href={`/trip/${trip.id}/plan`}>規劃</Link>
    </div>
  </section>;
  const stays = data ? tonightStays(data.stays, now).filter(s => data.guests.some(g => g.stay_id === s.id && g.member_id === myId)) : [];
  const zone = fixedItineraryZone(declaredStart, now, DESTINATIONS ? destination.query.data?.segments : [], data?.stays, data?.flights);
  const date = localDate(now, zone);
  const todayZoneLabel = '當地時間';
  const segments = [...(data?.flights ?? []).filter(f => data?.passengers.some(p => p.segment_id === f.id && p.member_id === myId)).map(f => ({ id: f.id, label: `${f.flight_no ?? '航班'} ${f.dep_airport ?? ''} → ${f.arr_airport ?? ''}`, dep: f.dep_local, arr: f.arr_local, depTz: f.dep_tz, arrTz: f.arr_tz, airports: { departure: f.dep_airport, arrival: f.arr_airport } })), ...(data?.transports ?? []).filter(t => t.dep_local && t.dep_tz).map(t => ({ id: t.id, label: `${t.from_station ?? ''} → ${t.to_station ?? ''}`, dep: t.dep_local!, arr: t.arr_local, depTz: t.dep_tz!, arrTz: t.arr_tz, airports: undefined }))].filter(s => instant(s.dep, s.depTz) >= now.getTime()).sort((a, b) => instant(a.dep, a.depTz) - instant(b.dep, b.depTz));
  const status = todayStatus(items, trip.start_date, zone, now, DESTINATIONS && (destination.query.data?.day_zero ?? false));
  const todayDay = itineraryTodayDay(trip.start_date, zone, now, DESTINATIONS && (destination.query.data?.day_zero ?? false));
  const itineraryReady = itemsState === 'ready' && (!DESTINATIONS || destination.query.isSuccess);
  const itineraryMessage = itemsState === 'loading' || (DESTINATIONS && destination.query.isPending) ? '載入今日行程中…' : '今日行程暫時無法讀取';
  const next = status.item;
  const nextLinks = next?.map_url ? (() => {
    try {
      const value = next.map_url.startsWith('[') ? JSON.parse(next.map_url)[0]?.url : next.map_url;
      return safeTravelUrl(value);
    } catch { return null; }
  })() : null;
  const minutes = status.label === '下一站' && next?.start_time ? Math.round((instant(`${date}T${next.start_time}`, zone) - now.getTime()) / 60000) : null;
  const relative = minutes !== null && minutes >= 0 ? minutes >= 60 ? `還有 ${Math.floor(minutes / 60)} 小時${minutes % 60 ? ` ${minutes % 60} 分鐘` : ''}` : `還有 ${minutes} 分鐘` : null;
  const detail = opened && <TravelDetails
    kind="wallet_item"
    id={opened.id}
    tripId={trip.id}
    title={`${categories[opened.category]} · ${opened.title}`}
    onClose={() => setOpened(null)}
  />;
  const segment = segments[0];
  const fullSegmentTime = segment ? `${segment.dep} ${segment.depTz} → ${segment.arr ?? '時間未定'} ${segment.arrTz ?? ''}` : '';
  const segmentLabel = segment ? todayTransportLabel(segment.dep, segment.depTz, segment.arr, segment.arrTz, date, segment.airports) : '';
  // Keep each supplied local clock and its zone together; break at date/route separators.
  const segmentTime = segmentLabel.split(/( · | → )/).map((part, index) => index % 2
    ? part : <span className="today-time-segment" key={index}>{part}</span>);
  if (home) {
    return (
      <section data-testid="travel-today" className="ui-panel today-home">
        <div className="today-scenery"><Landscape scene={sceneFor(trip.name)} /></div>
        <div className="today-home-copy">
          <h2>{trip.name} · 今天</h2>
          <p className="ui-muted" title={zone}>行程今天：{date.slice(5).replace('-', '/')} · {todayZoneLabel}</p>
          {query.isPending ? <p role="status">載入旅行資料中…</p> : query.isError ? <div role="alert">旅行資料載入失敗 <Button variant="ghost" onClick={() => query.refetch()}>重試</Button></div> : <>
            {!itineraryReady ? <p className="today-home-next">{itineraryMessage}</p> : <p className="today-home-next" title={`${date} ${next?.start_time ?? ''} ${zone}`}>
              {status.label} {next && `${next.start_time?.slice(0, 5) ?? ''} ${next.location}`}
            </p>}
            {tickets[0] ? <button className="today-home-ticket" onClick={() => setOpened(tickets[0])} title={`${tickets[0].use_local} ${tickets[0].tz}`}>
              <Ticket size={16} aria-hidden="true" />
              <span>{timeLabel(tickets[0].use_local, tickets[0].tz, false)} {tickets[0].title}</span>
              <strong>查看詳情</strong>
            </button> : <p className="ui-muted">今天沒有可使用的票券</p>}
            <p className="today-home-extra">
              {tickets.length > 1 && <span>另有 {tickets.length - 1} 張票券</span>}
              {segment && <span title={fullSegmentTime}>下一段交通 {segment.label} · {segmentTime}</span>}
            </p>
          </>}
        </div>
        <div className="today-home-actions">
          <Link className="ui-btn ui-btn-soft" aria-label="旅行票夾 · 開票夾" href={`/trip/${trip.id}/wallet`}><Ticket aria-hidden="true" />開票夾</Link>
          <Link className="ui-btn ui-btn-primary" href={itineraryReady ? `/trip/${trip.id}?day=${todayDay}` : `/trip/${trip.id}`}>{itineraryReady ? '看今天' : '查看今日行程'}</Link>
        </div>
        {detail}
      </section>
    );
  }
  return (
    <section data-testid="travel-today" className="ui-panel today-board today-trip">
      <h2 className="today-board-title">今天</h2>
      <p className="ui-muted col-span-full" title={zone}>行程今天：{date.slice(5).replace('-', '/')} · {todayZoneLabel}</p>
      {query.isPending ? <p role="status">載入旅行資料中…</p> : query.isError ? <p role="alert">
        旅行資料載入失敗 <Button onClick={() => query.refetch()}>重試</Button>
      </p> : <>
        <section className="today-next">
          <div className="today-next-art"><PlaceArt place={placeFor(next?.item_type, next?.location)} /></div>
          <div className="today-next-copy">
            {!itineraryReady ? <p role="status">{itineraryMessage}</p> : <><h3>{status.label}</h3>
            {next && <p className="today-next-name">{`${next.start_time?.slice(0, 5) ?? ''} ${next.location}`}</p>}
            {relative && <p className="today-relative">{relative}</p>}
            {status.laterDay !== undefined && (onSelectDay
              ? <Button variant="soft" onClick={() => onSelectDay(status.laterDay!)}>看 Day {status.laterDay} 行程</Button>
              : <Link className="ui-btn ui-btn-soft" href={`/trip/${trip.id}?day=${status.laterDay}`}>看 Day {status.laterDay} 行程</Link>)}
            {status.label === '今天還沒排行程' && <Link className="ui-btn ui-btn-soft" href={`/trip/${trip.id}/plan`}>去規劃</Link>}
            {nextLinks && <a href={nextLinks} target="_blank" rel="noreferrer" className="ui-btn ui-btn-soft"><Navigation aria-hidden="true" />導航</a>}</>}
            {ongoing && onSelectDay && <Button variant="soft" onClick={() => onSelectDay(todayDay)}>看今天</Button>}
          </div>
        </section>
        <section className="today-tickets">
          <div className="today-row-head"><Bubble tint="b"><Ticket /></Bubble><h3>今天的票券</h3></div>
          <p className="ui-muted">依各張票券的使用時區判定今天</p>
          <div className="today-ticket-list">
            {tickets.length ? tickets.map(ticket => <button key={ticket.id} className="today-ticket" onClick={() => setOpened(ticket)} title={`${ticket.use_local} ${ticket.tz}`}>
              <Ticket size={16} aria-hidden="true" />
              <span>{timeLabel(ticket.use_local, ticket.tz, false)} {ticket.title}</span>
              <strong>查看詳情</strong>
            </button>) : <p className="ui-muted">今天沒有可使用的票券</p>}
          </div>
        </section>
        <section className="today-stays">
          <div className="today-row-head"><Bubble tint="c"><BedDouble /></Bubble><h3>今晚住宿</h3></div>
          <div className="today-stay-list">
            {stays.length ? stays.map(stay => <div className="today-stay-row" key={stay.id}>
              <div><p className="today-stay-name">{stay.name}</p><p className="ui-muted today-address" title={stay.address ?? undefined}>{stay.address}</p></div>
              {safeTravelUrl(stay.map_url) && <a className="ui-btn ui-btn-ghost" href={safeTravelUrl(stay.map_url)!} target="_blank" rel="noreferrer" aria-label="開啟住宿地圖">地圖</a>}
            </div>) : <p className="ui-muted">尚無住宿安排，夜車或紅眼班機可略過</p>}
          </div>
        </section>
        <section className="today-transport">
          <div className="today-row-head"><Bubble tint="d"><TrainFront /></Bubble><h3>下一段交通</h3></div>
          {segment ? <div title={fullSegmentTime}><p className="today-route">{segment.label}</p><p className="ui-muted ui-num">{segmentTime}</p></div> : <p className="ui-muted">尚無後續航班或交通</p>}
        </section>
      </>}
      {deviceTz !== zone && <Disclosure summary="時區說明" className="today-zone">
        <p>{date} · 當地時間（{zone}）</p>
        <p>行程使用旅程固定時區；多城市旅程使用當日目的地時區。未設定時沿用首晚住宿或首段抵達時區，舊旅程預設台灣時間。</p>
      </Disclosure>}
      {detail}
    </section>
  );
}
