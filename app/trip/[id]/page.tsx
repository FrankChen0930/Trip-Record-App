'use client';
import { useSession } from '@/features/auth/hooks/useSession';
import { experienceNow } from '@/lib/uiux-clock';

import { useQuery } from '@tanstack/react-query';
import { recordsApi } from '@/features/records/api';
import { pretripEnabled } from '@/features/plan/pretripApi';
import { Bubble, Button } from '@/components/ui';
import { DESTINATIONS } from '@/lib/featureFlags';
import { useDestinations } from '@/features/destinations/hooks';
import { useRecordState } from '@/features/records/hooks';
import DailyRecord from '@/features/records/DailyRecord';
import { membershipEnabled, useMembership } from '@/features/management/hooks';
import { confirmInSession, isSessionChangedError } from '@/features/auth/sessionBoundary';
import QueryError from '@/components/QueryError';
import { travelEnabled } from '@/features/travel/api';
import { useRouter } from 'next/navigation';
import { FixedTimeline } from '@/features/travel/FixedTimeline';
import { TodayCard } from '@/features/travel/TodayCard';
import { useTravel } from '@/features/travel/hooks';
import { fixedItineraryZone, initialItineraryDay } from '@/features/travel/today-status';
import { useEffect, useState, useRef, useMemo } from 'react';
import { useParams } from 'next/navigation';
import { TransitionLink } from '@/features/transitions/TransitionLink';
import Sidebar from '@/components/Sidebar';
import BottomTabs from '@/components/BottomTabs';
import TripMore from '@/components/TripMore';
import Modal from '@/components/Modal';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmDialog';
import { ItinerarySkeleton } from '@/components/Skeleton';
import type { ItineraryItem } from '@/lib/types';
import { Menu, Plus, MapPin, Map, X, Ticket, ReceiptText, Heart } from 'lucide-react';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { useTripMembers } from '@/features/members/hooks/useTripMembers';
import { useItinerary } from '@/features/itinerary/hooks/useItinerary';
import { useSaveItinerary, useDeleteItinerary, useUpdateMemberTicket } from '@/features/itinerary/hooks/useItineraryMutations';
import DayRouteMap from '@/features/map/components/DayRouteMap';
import TripHero from '@/features/itinerary/components/TripHero';
import DayStrip from '@/features/itinerary/components/DayStrip';
import DaySummary from '@/features/itinerary/components/DaySummary';
import DayTimeline from '@/features/itinerary/components/DayTimeline';
import StayCard from '@/features/itinerary/components/StayCard';
import { dayDate, numberedPoints, tripProgress, mapLinks, midpointTime } from '@/features/itinerary/detail';
import { useGroups } from '@/features/groups/hooks/useGroups';
import './detail.css';
import { useDayTravelTimes } from '@/features/map/hooks/useOsrmRoute';
import PlaceLocateField, { type PlaceCoord } from '@/features/suggestions/components/PlaceLocateField';
export default function TripMasterPage() {
  const params = useParams();
  const router = useRouter();
  const {session}=useSession();
  const restoredPosition=useRef(false);
  const tripId = Array.isArray(params.id) ? params.id[0] : params.id;
  const destinations = useDestinations(tripId);
  const recordMember = useMembership();
  const records = useQuery({
    queryKey: ['records', recordMember.data?.id, tripId],
    queryFn: async () => ({ visits: await recordsApi.visits(tripId!), choices: await recordsApi.participation(tripId!), state: await recordsApi.state(tripId!) }),
    enabled: membershipEnabled && !!tripId && !!recordMember.data,
  });
  const { expenseLocked } = useRecordState(tripId);
  // 伺服器資料改由 feature hooks 提供（useItinerary 內含 Realtime 訂閱）
  const { data: tripInfo } = useTrip(tripId);
  const travel = useTravel(tripId ?? '');
  const tripZone = fixedItineraryZone(tripInfo && 'start_timezone' in tripInfo ? tripInfo.start_timezone : undefined, experienceNow(), DESTINATIONS ? destinations.query.data?.segments : [], travel.data?.stays, travel.data?.flights);
  // p9：票券名單限定為旅程所屬身分組的成員
  const { data: members, error: rosterError, isLoading: rosterLoading } = useTripMembers(tripId);
  const { data: itineraryBundle, isLoading: loading, isPending: itineraryPending, isError: itineraryError } = useItinerary(tripId);
  const data = useMemo(() => itineraryBundle?.items ?? [], [itineraryBundle]);
  const accommodations = tripInfo?.legacy_eligible === false ? [] : itineraryBundle?.accommodations ?? [];
  const saveItinerary = useSaveItinerary(tripId);
  const deleteItinerary = useDeleteItinerary(tripId);
  const updateTicket = useUpdateMemberTicket(tripId);
  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [mapHintDismissed, setMapHintDismissed] = useState(false); // P5d: 地圖提示（本次瀏覽有效）
  const [isFormOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [mapExpanded, setMapExpanded] = useState(false);
  const initializedTrip = useRef<string | null>(null);
  const { data: groups = [] } = useGroups();
  const [activeDay, setActiveDay] = useState(1);
  const [legacyDayZero, setShowDayZero] = useState(false);
  const showDayZero = DESTINATIONS ? (destinations.query.data?.day_zero ?? false) : legacyDayZero;
  const itemRefs = useRef<{ [key: string]: HTMLDivElement | null; }>({});
  const { toast } = useToast();
  const { confirm } = useConfirm();
  // 表單狀態
  const [day, setDay] = useState(1);
  const [startTime, setStartTime] = useState(DESTINATIONS ? '' : '08:00');
  const [endTime, setEndTime] = useState('');
  const [location, setLocation] = useState('');
  const [transport, setTransport] = useState('交通未定');
  const [itemType, setItemType] = useState('activity');
  const [note, setNote] = useState('');
  const [mapUrl, setMapUrl] = useState('');
  const [spotUrls, setSpotUrls] = useState<Record<string, string>>({});
  const [coord, setCoord] = useState<PlaceCoord | null>(null); // P5a: Google 定位座標
  const spots = useMemo(() => {
    return location.split(/[\/\+、，,]/).map(s => s.trim()).filter(Boolean);
  }, [location]);
  useEffect(() => {
    if (!tripId || !tripInfo || initializedTrip.current === tripId ||
      (DESTINATIONS && destinations.query.isPending) || (travelEnabled && travel.isPending)) return;
    const frame = requestAnimationFrame(() => {
      // Resolve once per entry. Polling, midnight and destination updates must
      // never take the selected day away from the person reading another day.
      let saved = false;
      try { saved = DESTINATIONS ? (destinations.query.data?.day_zero ?? false) : localStorage.getItem(`trip_${tripId}_dayZero`) === 'true'; } catch { /* Use the first numbered day when storage is unavailable. */ }
      setShowDayZero(saved);
      const count = tripProgress(tripInfo.start_date, tripInfo.end_date).total;
      const validDays = Array.from({ length: count }, (_, index) => index + (saved ? 0 : 1));
      const initial = initialItineraryDay(new URLSearchParams(window.location.search).get('day'), tripInfo.start_date, validDays, tripZone, experienceNow(), saved);
      initializedTrip.current = tripId;
      setActiveDay(initial);
      setDay(initial);
    });
    return () => cancelAnimationFrame(frame);
  }, [tripId, tripInfo, destinations.query.isPending, destinations.query.data?.day_zero, travel.isPending, tripZone]);
  useEffect(() => {
    if (!tripId || !session || !tripInfo || travel.isPending || destinations.query.isPending) return;
    const redirect = () => {
      if (!window.location.hash.startsWith('#shared-')) return;
      const count=tripProgress(tripInfo.start_date,tripInfo.end_date).total;
      const validDays=Array.from({length:count},(_,index)=>index+(showDayZero?0:1));
      const selected=initializedTrip.current===tripId?activeDay:initialItineraryDay(new URLSearchParams(window.location.search).get('day'),tripInfo.start_date,validDays,tripZone,experienceNow(),showDayZero);
      try{sessionStorage.setItem(`trip-return:${session.user.id}:${tripId}`,JSON.stringify({day:selected,scroll:window.scrollY}));}catch{}
      router.replace(`/trip/${tripId}/wallet${window.location.hash}`);
    };
    redirect(); window.addEventListener('hashchange', redirect);
    return () => window.removeEventListener('hashchange', redirect);
  }, [tripId, router, session, tripInfo, travel.isPending, destinations.query.isPending, activeDay, showDayZero, tripZone]);
  useEffect(() => {
    if(!tripId || !session)return;
    const remember=(event:MouseEvent)=>{
      const link=(event.target as Element).closest('a');
      if(!link || !new URL(link.href).pathname.startsWith(`/trip/${tripId}/`))return;
      try{sessionStorage.setItem(`trip-return:${session.user.id}:${tripId}`,JSON.stringify({day:activeDay,scroll:window.scrollY}));}catch{}
    };
    document.addEventListener('click',remember,true);
    return ()=>document.removeEventListener('click',remember,true);
  },[tripId,session,activeDay]);
  useEffect(()=>{
    if(!session || !tripId || loading || itineraryPending || travel.isPending || restoredPosition.current || !new URLSearchParams(window.location.search).has('return'))return;
    const frame=requestAnimationFrame(()=>{
      try{
        const saved=JSON.parse(sessionStorage.getItem(`trip-return:${session.user.id}:${tripId}`)??'null');
        if(saved && Number.isFinite(saved.scroll))window.scrollTo({top:saved.scroll,behavior:'instant'});
      }catch{}
      restoredPosition.current=true;
      const url=new URL(window.location.href);url.searchParams.delete('return');window.history.replaceState(window.history.state,'',url);
    });
    return ()=>cancelAnimationFrame(frame);
  },[session,tripId,loading,itineraryPending,travel.isPending]);
  const selectDay=(value:number)=>{
    initializedTrip.current=tripId??null;setActiveDay(value);setDay(value);setHighlightedId(null);
    const url=new URL(window.location.href);url.searchParams.set('day',String(value));window.history.replaceState(window.history.state,'',url);
  };
  const memberNicknames = useMemo(() => members.map(m => m.nickname), [members]);
  const updateMemberTicket = (itinerary_id: string, member_name: string, ticket_link: string | null, is_ready: boolean) => {
    updateTicket.mutate({ itinerary_id, member_name, ticket_link, is_ready });
  };
  const currentItems = useMemo(() => data.filter(i => i.day === activeDay), [data, activeDay]);
  const { data: travelLegs } = useDayTravelTimes(currentItems); // P5b: 相鄰定位點交通時間（OSRM）
  const days = useMemo(() => {
    const count = tripInfo?.start_date ? tripProgress(tripInfo.start_date, tripInfo.end_date).total : 1;
    return Array.from({ length: count }, (_, index) => showDayZero ? index : index + 1);
  }, [tripInfo, showDayZero]);
  const activeDate = tripInfo?.start_date
    ? new Date(Date.parse(tripInfo.start_date + 'T00:00:00Z') + (activeDay - (showDayZero ? 0 : 1)) * 86400000).toISOString().slice(0, 10)
    : '';
  const activityItems = currentItems.filter(item => item.item_type === 'activity');
  const visitedIds = records.data?.visits.flatMap(visit => visit.source_key?.startsWith('item:') ? [visit.source_key.slice(5)] : []) ?? [];
  const visitedCount = activityItems.filter(item => visitedIds.includes(item.id)).length;
  const votingEnabled = pretripEnabled && tripInfo?.legacy_eligible === false;
  const todayStay = accommodations.find(stay => stay.day === activeDay);
  const hasCoordinates = numberedPoints(currentItems).length > 0;
  const scrollToStop = (id: string) => {
    itemRefs.current[id]?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!location) { toast('請填寫地點', 'warning'); return; }
    let finalMapUrl = mapUrl;
    if (spots.length > 1) {
      const urlsToSave = spots
        .map(spot => ({ name: spot, url: spotUrls[spot] || '' }))
        .filter(u => u.url);
      if (urlsToSave.length > 0) finalMapUrl = JSON.stringify(urlsToSave);
      else finalMapUrl = '';
    }
    const payload = {
      day, start_time: startTime || null, end_time: endTime || null,
      location, transport_type: transport, item_type: itemType,
      note, trip_id: tripId, map_url: finalMapUrl,
      lat: coord?.lat ?? null, lng: coord?.lng ?? null, place_id: coord?.placeId ?? null,
    };
    try {
      await saveItinerary.mutateAsync({ id: editingId, payload });
      toast(editingId ? '行程已更新' : '行程已新增', 'success');
      setFormOpen(false);
      resetForm();
    } catch (error) {
      if (isSessionChangedError(error)) return;
      toast('儲存失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };
  const resetForm = () => {
    setEditingId(null); setLocation(''); setNote(''); setMapUrl(''); setSpotUrls({});
    setStartTime(DESTINATIONS ? '' : '08:00'); setEndTime('');
    setTransport(tripInfo?.default_transport ?? '交通未定'); // p10：預設帶旅程主要交通工具
    setItemType('activity');
    setCoord(null);
  };
  const handleEdit = (item: ItineraryItem) => {
    setEditingId(item.id); setDay(item.day); setStartTime(item.start_time || '');
    setEndTime(item.end_time || ''); setLocation(item.location);
    setTransport(item.transport_type); setItemType(item.item_type || 'activity');
    setNote(item.note || '');
    setCoord(item.lat != null && item.lng != null ? { lat: item.lat, lng: item.lng, placeId: item.place_id ?? null } : null);
    const links = mapLinks(item.map_url);
    const parsedUrls = Object.fromEntries(links.map(link => [link.name, link.url]));
    const defaultUrl = links[0]?.url || '';
    setMapUrl(defaultUrl);
    setSpotUrls(parsedUrls);
    setFormOpen(true);
  };
  const handleDelete = async (id: string) => {
    const ok = await confirmInSession(() => confirm({ message: '確定要刪除這筆行程嗎？', confirmText: '刪除', danger: true }));
    if (!ok) return;
    try {
      await deleteItinerary.mutateAsync(id);
      toast('行程已刪除', 'info');
    } catch (error) {
      if (isSessionChangedError(error)) return;
      toast('刪除失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };
  return (
    <div
      className="min-h-screen relative font-sans overflow-x-clip"
      style={{ background: 'transparent', color: 'var(--color-ink)' }}
    >
      {rosterError ? <QueryError error={rosterError} message="成員名冊載入失敗，請重新整理後再試。" /> : rosterLoading ? <p role="status" className="p-4">載入成員名冊中…</p> : null}
      <Sidebar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} currentPage="itinerary" />

      <div className="detail-hero-menu">
        <button onClick={() => setSidebarOpen(true)} aria-label="開啟選單" className="ui-glass">
          <Menu className="w-6 h-6" />
        </button>
      </div>

      <TripHero
        tripId={tripId ?? ''}
        timeZone={tripZone}
        trip={tripInfo}
        group={groups.find(group => group.id === tripInfo?.group_id)}
        people={members.map(member => ({ id: member.id, name: member.nickname }))}
      />
      <div className="detail-quick-area">
        <div className="ui-tiles">
          <button
            className="ui-tile"
            aria-label="新增行程 · 加行程"
            disabled={expenseLocked}
            onClick={() => { resetForm(); setDay(activeDay); setFormOpen(true); }}
          >
            <Bubble tint="a">
              <Plus />
            </Bubble>
            加行程
          </button>
          {travelEnabled && <TransitionLink className="ui-tile" href={`/trip/${tripId}/wallet`}>
            <Bubble tint="b">
              <Ticket />
            </Bubble>
            開票夾
          </TransitionLink>}
          {expenseLocked ? <button className="ui-tile" disabled>
            <Bubble tint="c">
              <ReceiptText />
            </Bubble>
            記一筆
          </button> : <TransitionLink className="ui-tile" href={`/trip/${tripId}/expense?new=1`}>
            <Bubble tint="c">
              <ReceiptText />
            </Bubble>
            記一筆
          </TransitionLink>}
          {expenseLocked || !votingEnabled ? <button className="ui-tile" disabled>
            <Bubble tint="d">
              <Heart />
            </Bubble>
            去投票
          </button> : <TransitionLink className="ui-tile" href={`/trip/${tripId}/plan#vote`}>
            <Bubble tint="d">
              <Heart />
            </Bubble>
            去投票
          </TransitionLink>}
        </div>
        {tripId && <TripMore tripId={tripId} />}
      </div>
      {travelEnabled && tripInfo && <TodayCard trip={tripInfo} items={data} itemsState={itineraryPending ? 'loading' : itineraryError ? 'error' : 'ready'} onSelectDay={value => {
        selectDay(value);
        document.querySelector('.detail-days')?.scrollIntoView({ block: 'start', behavior: 'auto' });
      }} />}
      <DayStrip
        timeZone={tripZone}
        days={days}
        activeDay={activeDay}
        startDate={tripInfo?.start_date}
        dayZero={showDayZero}
        items={data}
        stays={accommodations}
        onSelect={value => { selectDay(value); }}
      />
      <main className="detail-body">
        <section className="trip-detail-tiles detail-main">

          <DaySummary
            day={activeDay}
            date={dayDate(tripInfo?.start_date, activeDay, showDayZero)}
            items={currentItems}
            legs={travelLegs}
            stay={todayStay}
          />
          {membershipEnabled && <div className="detail-visited-progress">
            <span>{visitedCount} / {activityItems.length} 已造訪</span>
            <div className="ui-progress">
              <i style={{ width: `${activityItems.length ? visitedCount / activityItems.length * 100 : 0}%` }} />
            </div>
          </div>}

          {loading ? <ItinerarySkeleton /> : <DayTimeline
            readOnly={expenseLocked}
            key={activeDay}
            items={currentItems}
            legs={travelLegs}
            highlightedId={highlightedId}
            onHighlight={setHighlightedId}
            onEdit={handleEdit}
            onDelete={handleDelete}
            onTicket={updateMemberTicket}
            members={memberNicknames}
            itemRefs={itemRefs}
            fixed={tripId ? slot => <>{travelEnabled && <FixedTimeline tripId={tripId} date={activeDate} items={currentItems} slot={slot} />}</> : undefined}
            visitedIds={visitedIds}
            showVisits={membershipEnabled}
            onVisit={() => { const panel = document.getElementById('daily-record'); panel?.scrollIntoView({ block: 'start', behavior: 'auto' }); panel?.focus({ preventScroll: true }); }}
            onInsert={(before, after) => { resetForm(); setDay(activeDay); setStartTime(midpointTime(before.start_time, after.start_time)); setFormOpen(true); }}
          />}
          {membershipEnabled && tripId && <DailyRecord tripId={tripId} day={activeDay} date={activeDate} items={activityItems} />}
          {!loading && todayStay && <div className="detail-mobile-stay">
            <StayCard stay={todayStay} />
          </div>}
        </section>
        {!loading && <aside className="detail-side">
          {hasCoordinates ? <section aria-label="當日路線地圖" className="detail-map-panel">
            <DayRouteMap
              items={currentItems}
              className={`detail-route-map${mapExpanded ? ' is-expanded' : ''}`}
              highlightedId={highlightedId}
              onMarkerHover={setHighlightedId}
              onMarkerClick={id => { setHighlightedId(id); scrollToStop(id); }}
            />
            <button
              className="detail-map-toggle"
              aria-expanded={mapExpanded}
              onClick={() => setMapExpanded(value => !value)}
            >{mapExpanded ? '收合地圖' : '展開地圖'}</button>
          </section> : !mapHintDismissed && <div className="detail-map-hint">
            <Map size={20} aria-hidden="true" />
            <p>本日行程還沒有定位點…編輯行程按「用 Google 定位」，或到規劃頁加入已定位項目。</p>
            <TransitionLink href={`/trip/${tripId}/plan`}>去規劃</TransitionLink>
            <button aria-label="關閉地圖提示" onClick={() => setMapHintDismissed(true)}>
              <X size={18} />
            </button>
          </div>}
          {todayStay && <div className="detail-desktop-stay">
            <StayCard stay={todayStay} />
          </div>}
        </aside>}
      </main>


      {/* 新增/編輯行程 Modal */}
      <Modal isOpen={isFormOpen} onClose={() => setFormOpen(false)} title={editingId ? '編輯行程' : '新增行程'}>
        <form onSubmit={handleSubmit} className="detail-stop-form">
          <div className="ui-segment mb-6">
            <button type="button" onClick={() => setItemType('activity')} aria-pressed={itemType === 'activity'} >一般行程</button>
            <button
              type="button"
              onClick={() => { setItemType('ticket'); setTransport('高鐵'); }}
              aria-pressed={itemType === 'ticket'}
            >交通票券</button>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <label className="ui-field">
                開始時間
                <input
                  aria-label="行程開始時間（可留空）"
                  type="time"
                  value={startTime}
                  onChange={e => setStartTime(e.target.value)}
                  className="ui-input"
                />
              </label>
              <label className="ui-field">
                結束時間
                <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)} className="ui-input" />
              </label>
            </div>
            <label className="ui-field">
              地點
              <input
                value={location}
                onChange={e => setLocation(e.target.value)}
                className="ui-input"
                placeholder="地點 (例: 騎車90分鐘 / 台中隨興)"
              />
            </label>

            {/* P5a: Google 定位（存座標供當日地圖與交通時間使用） */}
            <PlaceLocateField query={location} value={coord} onChange={setCoord} />

            <div className="relative">
              {spots.length <= 1 ? (
                <div className="relative">
                  <input
                    aria-label="Google Maps 分享連結"
                    value={mapUrl}
                    onChange={e => setMapUrl(e.target.value)}
                    className="w-full bg-[var(--color-surface-tinted)] p-4 pl-12 rounded-xl outline-none border border-[var(--color-border-strong)] text-xs font-mono focus:ring-2 focus:ring-[var(--color-primary)] transition-all font-bold"
                    placeholder="Google Maps 分享連結"
                  />
                  <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-[var(--color-primary)]" />
                </div>
              ) : (
                <div
                  className="space-y-3 bg-[var(--color-surface-tinted)]/60 p-4 rounded-xl border border-[var(--color-border-strong)]"
                >
                  <div className="text-xs font-bold text-[var(--color-primary-strong)] mb-2 flex items-center gap-1">
                    <MapPin className="w-4 h-4" />
                    設定多個景點連結
                  </div>
                  {spots.map((spot, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <div className="w-1/3 text-xs font-bold text-[var(--color-ink-muted)] truncate" title={spot}>{spot}</div>
                      <div className="relative flex-1">
                        <input
                          aria-label={`${spot} 連結`}
                          value={spotUrls[spot] || ''}
                          onChange={e => setSpotUrls(prev => ({ ...prev, [spot]: e.target.value }))}
                          className="w-full bg-surface p-3 rounded-xl outline-none border border-[var(--color-border-strong)] text-xs font-mono focus:ring-2 focus:ring-[var(--color-primary)] transition-all shadow-sm"
                          placeholder={`${spot} 連結`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <label className="ui-field">
              交通方式
              <select aria-label="交通方式" value={transport} onChange={e => setTransport(e.target.value)} className="ui-input">
                {itemType === 'ticket' ? (
                  <>
                    <option>高鐵</option>
                    <option>火車</option>
                    <option>其他</option>
                  </>
                ) : (
                  <>
                    <option>交通未定</option>
                    <option>機車</option>
                    <option>汽車</option>
                    <option>火車</option>
                    <option>高鐵</option>
                    <option>步行</option>
                  </>
                )}
              </select>
            </label>
            <label className="ui-field">
              備註
              <textarea
                value={note}
                onChange={e => setNote(e.target.value)}
                className="ui-input h-24"
                placeholder="備註..."
              />
            </label>
          </div>

          <div className="detail-form-footer">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="flex-1 py-4 text-[var(--color-ink-muted)] font-bold hover:text-[var(--color-ink)] transition-colors"
            >取消</button>
            <Button type="submit" busy={saveItinerary.isPending}>儲存行程</Button>
          </div>
        </form>
      </Modal>

      <BottomTabs />
    </div>
  );
}
