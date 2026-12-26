'use client';
import '@/features/plan/plan.css';
import { PlaceArt } from '@/components/scene/PlaceArt';
import { placeFor } from '@/lib/scene';
import { Button } from '@/components/ui/Button';
import PreferencesPanel from '@/features/preferences/PreferencesPanel';
import DestinationPanel from '@/features/destinations/DestinationPanel';
import { DESTINATIONS } from '@/lib/featureFlags';
import { useDestinations } from '@/features/destinations/hooks';
import { travelEnabled } from '@/features/travel/api';
import { captureSessionOperation, confirmInSession, isSessionChangedError } from '@/features/auth/sessionBoundary';
import { authFetch } from '@/lib/authFetch';
import { useEffect, useRef, useState, useSyncExternalStore, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import { useToast } from '@/components/Toast';
import { DndContext, useDraggable, useDroppable, DragEndEvent, DragOverlay, TouchSensor, MouseSensor, useSensor, useSensors } from '@dnd-kit/core';
import type { ItineraryItem, BucketItem, TripAccommodation } from '@/lib/types';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { QueryError } from '@/components/QueryError';
import PretripPanel from '@/features/plan/PretripPanel';
import { pretripEnabled } from '@/features/plan/pretripApi';
import { usePlanData } from '@/features/plan/hooks/usePlanData';
import { useAssignBucket, useInsertItinerary, useRemoveItinerary, useAddBucket, useSaveAccommodation, useMoveItinerary, useUnassignItinerary, useUpdateItineraryItem, useUpdateBucketItem, useRemoveBucketItem, useSetDefaultTransport, } from '@/features/plan/hooks/usePlanMutations';
import { useConfirm } from '@/components/ConfirmDialog';
import PlaceLocateField, { type PlaceCoord } from '@/features/suggestions/components/PlaceLocateField';
import { Settings2, Menu, Navigation, CheckCircle2, Clock, Trash2, Plus, GripVertical, MapPin, Map, Compass, ChevronUp, ChevronDown, Bed, Edit2, Link as LinkIcon, Crosshair, Star, ListPlus } from 'lucide-react';
import type { WishPlace } from '@/lib/types';
import { useWishPlaces, wishStatus } from '@/features/wishlist/hooks/useWishPlaces';
import Modal from '@/components/Modal';
import PlanMapPanel from '@/features/map/components/PlanMapPanel';
import ResizeHandle from '@/components/ui/ResizeHandle';
import { usePanelSizes, type PanelName } from '@/features/plan/hooks/usePanelSizes';
// --- DND Draggable Item（備選池卡：可拖、點擊編輯、定位/刪除鈕常駐） ---
function DraggableBucketItem({ item, onLocate, onEdit, onDelete }: {
  item: BucketItem;
  onLocate: (item: BucketItem) => void;
  onEdit: (item: BucketItem) => void;
  onDelete: (item: BucketItem) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `bucket-${item.id}`,
    data: { type: 'BucketItem', item }
  });
  const located = item.lat != null && item.lng != null;
  return (<div
    ref={setNodeRef}
    {...listeners}
    {...attributes}
    onClick={() => onEdit(item)}
    className={`p-3 bg-surface border border-[var(--color-border)] rounded-xl shadow-sm mb-2 flex items-start gap-2 ${isDragging ? 'opacity-50' : 'hover:shadow-md'} transition-all cursor-grab active:cursor-grabbing`}
  >
    <span className="plan-bucket-art">
      <PlaceArt place={placeFor(item.category, item.title)} />
    </span>
    <div className="flex-1 min-w-0">
      <h4 className="font-bold text-sm text-[var(--color-ink)] flex items-center gap-1">
        <span className="truncate">{item.title}</span>
        {located && <MapPin className="w-3 h-3 text-[var(--color-primary)] flex-shrink-0" aria-label="已定位" />}
        {item.rating != null && <span className="text-[11px] text-[var(--tint-e-ink)] font-bold flex-shrink-0">★{item.rating}</span>}
      </h4>
      {item.note && <p className="text-xs text-[var(--color-ink-muted)] mt-1 line-clamp-1">{item.note}</p>}
    </div>
    <div className="flex flex-col gap-0.5 flex-shrink-0">
      {!located && (<button
        onClick={(e) => { e.stopPropagation(); onLocate(item); }}
        className="p-1.5 rounded-lg text-[var(--color-ink-muted)] hover:bg-[var(--color-primary-soft)] hover:text-[var(--color-ink)] transition-all"
        title="用 Google 定位這個項目"
      >
        <Crosshair className="w-3.5 h-3.5" />
      </button>)}
      <button
        onClick={(e) => { e.stopPropagation(); onDelete(item); }}
        className="p-1.5 rounded-lg text-[var(--color-ink-muted)] hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger-ink)] transition-all"
        title="刪除"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  </div>);
}
// --- 行程格內的卡片（P5d：可拖到別格 / 拖回備選池、點擊編輯） ---
function DraggableItineraryCard({ item, onRemove, onEdit }: {
  item: ItineraryItem;
  timeStr: string;
  onRemove: (id: string) => void;
  onEdit: (item: ItineraryItem) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `itin-${item.id}`,
    data: { type: 'ItineraryCard', item }
  });
  return (<div
    ref={setNodeRef}
    {...listeners}
    {...attributes}
    onClick={() => onEdit(item)}
    className={`plan-board-stop bg-surface rounded-lg border border-[var(--color-border)] relative hover:border-[var(--color-border-brand)] transition-colors cursor-grab active:cursor-grabbing ${isDragging ? 'opacity-40' : ''}`}
  >
    <div className="plan-stop-copy">
      <span className="plan-stop-time">{item.start_time?.substring(0, 5) || '時間未定'}</span>
      <h4 className="plan-board-stop-title">
        <PlaceArt place={placeFor(item.item_type, item.location)} />
        <span title={item.location}>{item.location}</span>
        {item.lat != null && item.lng != null && <MapPin aria-label="已定位" size={12} />}
      </h4>
    </div>
    <button
      onClick={event => { event.stopPropagation(); onRemove(item.id); }}
      className="plan-stop-remove"
      title="刪除"
    >
      <Trash2 aria-hidden="true" size={16} />
    </button>
  </div>);
}
// --- 備選池整欄是 drop zone（行程卡拖回來＝退回備選） ---
function BucketPoolDropZone({ children }: {
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: 'bucket-pool' });
  return (<div
    ref={setNodeRef}
    className={`flex-1 overflow-y-auto p-3 custom-scrollbar transition-colors ${isOver ? 'bg-[var(--color-primary-soft)]/50 ring-2 ring-inset ring-[var(--color-primary)] rounded-lg' : ''}`}
  >
    {children}
  </div>);
}
// --- Spreadsheet Grid Droppable Cell ---
function DroppableTimeCell({ dayNum, timeStr, items, onRemoveItem, onInsert, onEditItem, height }: {
  dayNum: number;
  timeStr: string;
  items: ItineraryItem[];
  onRemoveItem: (id: string) => void;
  onInsert: (day: number, time: string) => void;
  onEditItem: (item: ItineraryItem) => void;
  height: number;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `cell-${dayNum}-${timeStr}`,
    data: { day: dayNum, time: timeStr }
  });
  return (<div
    ref={setNodeRef}
    data-slot-time={timeStr}
    data-slot-day={dayNum}
    style={{ height }}
    className={`plan-time-cell border-b border-r border-[var(--color-border)] relative ${isOver ? 'bg-[var(--color-primary-soft)] ring-2 ring-inset ring-[var(--color-primary)]' : ''}`}
  >
    {items.length === 0 ? (
      <button
        onClick={() => onInsert(dayNum, timeStr)}
        aria-label={`新增 Day ${dayNum} ${timeStr} 行程`}
        className="plan-add-stop"
      >
        <Plus aria-hidden="true" />
      </button>
    ) : (
      <div className="plan-slot-stops">
        {items.map(item => (
          <DraggableItineraryCard key={item.id} item={item} timeStr={timeStr} onRemove={onRemoveItem} onEdit={onEditItem} />
        ))}
      </div>
    )}
  </div>);
}
const subscribePreference = (callback: () => void) => {
  window.addEventListener('storage', callback);
  return () => window.removeEventListener('storage', callback);
};
// --- Daily Accommodation Block ---
function AccommodationCell({ day, data, tripId, disabled }: {
  day: number;
  data?: TripAccommodation;
  tripId: string;
  disabled: boolean;
}) {
  const { toast } = useToast();
  const saveAccommodation = useSaveAccommodation(tripId);
  const revision = useRef(0);
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState(data?.name || '');
  const [mapUrl, setMapUrl] = useState(data?.map_url || '');
  const [bookingUrl, setBookingUrl] = useState(data?.booking_url || '');
  const [checkIn, setCheckIn] = useState(data?.check_in?.substring(0, 5) || '');
  const [checkOut, setCheckOut] = useState(data?.check_out?.substring(0, 5) || '');
  const [note, setNote] = useState(data?.note || '');
  const startEditing = () => {
    setIsEditing(true);
    setName(data?.name || '');
    setMapUrl(data?.map_url || '');
    setBookingUrl(data?.booking_url || '');
    setCheckIn(data?.check_in?.substring(0, 5) || '');
    setCheckOut(data?.check_out?.substring(0, 5) || '');
    setNote(data?.note || '');
  };
  const handleSave = async () => {
    if (disabled || !name)
      return;
    const savedRevision = revision.current;
    try {
      await saveAccommodation.mutateAsync({ id: data?.id ?? null, day, name, mapUrl, bookingUrl, checkIn, checkOut, note });
      if (revision.current !== savedRevision)
        return;
      toast('住宿已更新', 'success');
      setIsEditing(false);
    }
    catch (error) {
      if (isSessionChangedError(error))
        return;
      toast('儲存失敗', 'error');
    }
  };
  return (<div className="border-b border-r border-[var(--color-border)] p-3 bg-[var(--tint-d)] flex flex-col min-h-[120px]">
    <div className="flex justify-between items-center mb-2">
      <span className="flex items-center gap-1 text-[var(--tint-d-ink)] font-bold text-[11px] tracking-normal">
        <Bed className="w-3.5 h-3.5" />
        本日住宿</span>
      {data?.id && !isEditing && <button onClick={startEditing} className="text-[var(--color-ink-muted)] hover:text-[var(--tint-d-ink)] p-1">
        <Edit2 className="w-3 h-3" />
      </button>}
    </div>
    {isEditing || !data?.id ? (<div className="flex flex-col gap-1.5 focus-within:z-10 mt-1">
      <input
        value={name}
        onChange={e => { setIsEditing(true); revision.current++; setName(e.target.value); }}
        placeholder="住宿名稱"
        className="text-xs p-2 rounded-lg border border-[var(--color-border)] w-full outline-none focus:ring-1 focus:ring-[var(--color-primary)]"
      />
      <input
        value={mapUrl}
        onChange={e => { setIsEditing(true); revision.current++; setMapUrl(e.target.value); }}
        placeholder="網址 (地圖)"
        className="text-xs p-2 rounded-lg border border-[var(--color-border)] w-full outline-none focus:ring-1 focus:ring-[var(--color-primary)]"
      />
      <input
        value={bookingUrl}
        onChange={e => { setIsEditing(true); revision.current++; setBookingUrl(e.target.value); }}
        placeholder="網址 (訂房網)"
        className="text-xs p-2 rounded-lg border border-[var(--color-border)] w-full outline-none focus:ring-1 focus:ring-[var(--color-primary)]"
      />
      <div className="flex items-center gap-1">
        <label className="text-[11px] font-bold text-[var(--tint-d-ink)] w-7 flex-shrink-0">入住</label>
        <input
          type="time"
          value={checkIn}
          onChange={e => { setIsEditing(true); revision.current++; setCheckIn(e.target.value); }}
          className="flex-1 min-w-0 text-xs p-1.5 rounded-lg border border-[var(--color-border)] outline-none focus:ring-1 focus:ring-[var(--color-primary)]"
        />
        <label className="text-[11px] font-bold text-[var(--tint-d-ink)] w-7 flex-shrink-0 text-right">退房</label>
        <input
          type="time"
          value={checkOut}
          onChange={e => { setIsEditing(true); revision.current++; setCheckOut(e.target.value); }}
          className="flex-1 min-w-0 text-xs p-1.5 rounded-lg border border-[var(--color-border)] outline-none focus:ring-1 focus:ring-[var(--color-primary)]"
        />
      </div>
      <textarea
        value={note}
        onChange={e => { setIsEditing(true); revision.current++; setNote(e.target.value); }}
        placeholder="備註 / 注意事項（門禁、停車、早餐…）"
        rows={2}
        className="text-xs p-2 rounded-lg border border-[var(--color-border)] w-full outline-none focus:ring-1 focus:ring-[var(--color-primary)] resize-none"
      />
      <div className="flex gap-1 mt-1">
        <button
          onClick={handleSave}
          className="flex-1 py-1.5 bg-[var(--color-action)] text-[var(--color-on-action)] font-bold text-xs rounded-lg hover:bg-[var(--color-action-hover)] shadow-sm transition"
        >儲存</button>
        {(isEditing && data?.id) && <button
          onClick={() => { setIsEditing(false); }}
          className="flex-1 py-1.5 bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)] font-bold text-xs rounded-lg hover:bg-[var(--color-surface-hover)] transition"
        >取消</button>}
      </div>
    </div>) : (<div className="flex flex-col gap-1 mt-1">
      <h4 className="font-bold text-[13px] text-[var(--color-ink)] leading-tight mb-1">{data?.name}</h4>
      {(data?.check_in || data?.check_out) && (<p className="text-xs text-[var(--tint-d-ink)] font-bold">
        {data?.check_in && `入住 ${data.check_in.substring(0, 5)}`}{data?.check_in && data?.check_out && ' ・ '}{data?.check_out && `退房 ${data.check_out.substring(0, 5)}`}
      </p>)}
      {data?.note && <p className="text-xs text-[var(--color-ink-muted)] leading-relaxed whitespace-pre-wrap">{data.note}</p>}
      {data?.map_url && <a
        href={data.map_url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs text-[var(--tint-d-ink)] hover:text-[var(--tint-d-ink)] font-medium flex items-center gap-1 bg-surface p-1.5 rounded border border-[var(--color-border)] shadow-sm"
      >
        <Map className="w-3 h-3" />
        地圖導航</a>}
      {data?.booking_url && <a
        href={data.booking_url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs text-[var(--tint-b-ink)] hover:text-[var(--tint-b-ink)] font-medium flex items-center gap-1 bg-surface p-1.5 rounded border border-[var(--color-border)] shadow-sm"
      >
        <LinkIcon className="w-3 h-3" />
        訂房資訊</a>}
    </div>)}
  </div>);
}
// --- Main Page ---
export default function PlanPage() {
  const panels = usePanelSizes();
  const resizeHandle = (panel: PanelName) => (<ResizeHandle
    orientation={panel === 'mobile' ? 'horizontal' : 'vertical'}
    label={panel === 'bucket' ? '調整備選池寬度' : panel === 'mobile' ? '調整地圖高度' : '調整地圖寬度'}
    value={panels.values[panel] * (panel === 'map' ? 100 : 1)}
    min={panels.limits[panel].min * (panel === 'map' ? 100 : 1)}
    max={panels.limits[panel].max * (panel === 'map' ? 100 : 1)}
    step={panel === 'bucket' ? panels.width * 0.02 : 2}
    invert={panel === 'bucket'}
    unitsPerPixel={panel === 'map' ? 100 / panels.width : panel === 'bucket' ? -1 : 100 / (typeof window === 'undefined' ? 800 : window.innerHeight)}
    onChange={value => panels.change(panel, panel === 'map' ? value / 100 : value)}
    onReset={() => panels.reset(panel)}
    className={panel === 'mobile' ? 'lg:!hidden' : '!hidden lg:!flex'}
  />);
  const params = useParams();
  const tripId = Array.isArray(params.id) ? params.id[0] : params.id;
  const destinations = useDestinations(tripId);
  const router = useRouter();
  const { toast } = useToast();
  // 伺服器資料改由 feature hooks 提供
  const tripQuery = useTrip(tripId);
  const { data: tripInfo } = tripQuery;
  const newPretrip = pretripEnabled && tripInfo?.legacy_eligible === false;
  const planQuery = usePlanData(tripId);
  const { data: planData } = planQuery;
  const planError = tripQuery.isError || planQuery.isError;
  const retryPlan = () => { void tripQuery.refetch(); void planQuery.refetch(); };
  const writesAllowed = useRef(!planError);
  useEffect(() => { writesAllowed.current = !planError; }, [planError]);
  const itinerary = useMemo(() => planData?.itinerary ?? [], [planData]);
  const accommodations = planData?.accommodations ?? [];
  // 下游有 useMemo 依賴（bucketPlaceIds/bucketTitles），需要穩定的參考
  const bucketList = useMemo(() => planData?.bucketList ?? [], [planData]);
  // p10：新卡預設帶旅程主要交通工具
  const defaultTransport = tripInfo?.default_transport ?? '交通未定';
  const assignBucket = useAssignBucket(tripId, defaultTransport, tripInfo);
  const insertItinerary = useInsertItinerary(tripId, defaultTransport);
  const removeItinerary = useRemoveItinerary(tripId);
  const addBucket = useAddBucket(tripId);
  // P5d: 雙向拖曳與卡片編輯
  const moveItinerary = useMoveItinerary(tripId);
  const unassignItinerary = useUnassignItinerary(tripId);
  const updateItineraryItem = useUpdateItineraryItem(tripId);
  const updateBucketItem = useUpdateBucketItem(tripId);
  const removeBucketItem = useRemoveBucketItem(tripId);
  const { confirm } = useConfirm();
  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [phoneView, setPhoneView] = useState('vote');
  const boardRef = useRef<HTMLDivElement>(null);
  const boardPositioned = useRef(false);
  useEffect(() => {
    if (tripQuery.isLoading || planQuery.isLoading) return;
    const openVote = () => {
      if (window.location.hash !== '#vote')
        return;
      setPhoneView('vote');
      requestAnimationFrame(() => {
        if (window.matchMedia('(min-width: 1024px)').matches) {
          const section = document.getElementById('plan-vote');
          section?.scrollIntoView({ block: 'nearest' });
          section?.focus({ preventScroll: true });
        }
      });
    };
    openVote();
    window.addEventListener('hashchange', openVote);
    return () => window.removeEventListener('hashchange', openVote);
  }, [tripQuery.isLoading, planQuery.isLoading]);
  useEffect(() => {
    if (boardPositioned.current || !itinerary.length || !boardRef.current || (window.innerWidth < 1024 && phoneView !== 'board'))
      return;
    const first = itinerary.filter(i => i.start_time).map(i => i.start_time!).sort()[0];
    if (!first)
      return;
    boardPositioned.current = true;
    const row = boardRef.current.querySelector<HTMLElement>(`[data-slot-time="${first.slice(0, 2)}:${Number(first.slice(3, 5)) < 30 ? '00' : '30'}"]`);
    if (row)
      boardRef.current.scrollTop = Math.max(0, row.offsetTop - 100);
  }, [itinerary, phoneView]);
  // Grid State
  const [startHour, setStartHour] = useState(7);
  const [endHour, setEndHour] = useState(21);
  const storedDayZero = useSyncExternalStore(subscribePreference, () => {
    try {
      return localStorage.getItem(`trip_${tripId}_dayZero`) === 'true';
    }
    catch {
      return false;
    }
  }, () => false);
  const [dayZeroDraft, setShowDayZero] = useState<{
    tripId: string | undefined;
    value: boolean;
  } | null>(null);
  const showDayZero = DESTINATIONS ? (destinations.query.data?.day_zero ?? false) : dayZeroDraft && dayZeroDraft.tripId === tripId ? dayZeroDraft.value : storedDayZero;
  const handleToggleDayZero = (checked: boolean) => {
    if (DESTINATIONS) {
      if (destinations.query.data)
        destinations.mutation.mutate({ ...destinations.query.data, day_zero: checked }, { onError: () => toast('Day 0 儲存失敗，請重試', 'error') });
      return;
    }
    setShowDayZero({ tripId, value: checked });
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`trip_${tripId}_dayZero`, checked.toString());
    }
  };
  // P5e: 補定位模式（在常駐地圖上完成）
  const [locateTarget, setLocateTarget] = useState<BucketItem | null>(null);
  const openLocate = (item: BucketItem) => { setLocateTarget(item); setPhoneView('map'); };
  // 從探索清單匯入備選池
  const [isImportOpen, setImportOpen] = useState(false);
  const { data: wishPlaces = [] } = useWishPlaces();
  const bucketPlaceIds = useMemo(() => new Set(bucketList.map(b => b.place_id).filter(Boolean) as string[]), [bucketList]);
  const importWish = async (p: WishPlace) => {
    if (!writesAllowed.current)
      return;
    try {
      await addBucket.mutateAsync({
        trip_id: tripId, category: 'attraction', title: p.title,
        note: p.note ?? null, link: p.source_url ?? null,
        lat: p.lat, lng: p.lng, place_id: p.place_id, address: p.address, rating: p.rating,
      });
      toast(`「${p.title}」已加入備選池`, 'success');
    }
    catch (error) {
      if (isSessionChangedError(error))
        return;
      toast('匯入失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };
  // p10：主要交通工具設定
  const setDefaultTransport = useSetDefaultTransport(tripId);
  const [isTransportOpen, setTransportOpen] = useState(false);
  const [applyTransportToExisting, setApplyTransportToExisting] = useState(false);
  const pickTransport = async (transport: string) => {
    if (!writesAllowed.current)
      return;
    try {
      await setDefaultTransport.mutateAsync({ transport, applyToExisting: applyTransportToExisting, expectedVersion: tripInfo?.version });
      toast(applyTransportToExisting ? `主要交通已設為${transport}，並套用到現有行程卡` : `主要交通已設為${transport}，之後的新行程卡都會預設${transport}`, 'success');
      setTransportOpen(false);
      setApplyTransportToExisting(false);
    }
    catch (error) {
      if (isSessionChangedError(error))
        return;
      toast('設定失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };
  // 從 Google Maps 已儲存清單匯入備選池（貼分享連結 → 解析 → 勾選匯入）
  const [isGListOpen, setGListOpen] = useState(false);
  const [glistUrl, setGlistUrl] = useState('');
  const [glistLoading, setGlistLoading] = useState(false);
  const [glistResult, setGlistResult] = useState<{
    title: string;
    places: {
      name: string;
      address: string | null;
      lat: number | null;
      lng: number | null;
      note: string | null;
    }[];
  } | null>(null);
  const [glistChecked, setGlistChecked] = useState<boolean[]>([]);
  const bucketTitles = useMemo(() => new Set(bucketList.map(b => b.title)), [bucketList]);
  const closeGList = () => { setGListOpen(false); setGlistUrl(''); setGlistResult(null); setGlistChecked([]); };
  const parseGList = async () => {
    const operation = captureSessionOperation();
    if (!glistUrl.trim()) {
      toast('請先貼上清單分享連結', 'warning');
      return;
    }
    setGlistLoading(true);
    try {
      const res = await operation.run(() => authFetch('/api/places/import-list', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: glistUrl.trim() }),
      }));
      const data = await operation.run(() => res.json());
      if (!res.ok)
        throw new Error(data.error || `解析失敗 (${res.status})`);
      setGlistResult(data);
      // 預設全勾，但已在備選池的（同名）不勾
      setGlistChecked(data.places.map((p: {
        name: string;
      }) => !bucketTitles.has(p.name)));
    }
    catch (error) {
      if (isSessionChangedError(error))
        return;
      toast(error instanceof Error ? error.message : '解析失敗', 'error');
    }
    finally {
      setGlistLoading(false);
    }
  };
  const importGList = async () => {
    if (!writesAllowed.current)
      return;
    const operation = captureSessionOperation();
    if (!glistResult)
      return;
    const picked = glistResult.places.filter((_, i) => glistChecked[i]);
    if (picked.length === 0) {
      toast('沒有勾選任何地點', 'warning');
      return;
    }
    try {
      for (const p of picked) {
        if (!writesAllowed.current)
          return;
        // 名稱像住宿的自動歸類（與行程卡語意色一致）
        const isAcc = /民宿|飯店|旅店|酒店|營地|露營|B&B|HOTEL|HOSTEL/i.test(p.name);
        await operation.run(() => addBucket.mutateAsync({
          trip_id: tripId, category: isAcc ? 'accommodation' : 'attraction', title: p.name,
          note: p.note, link: null, lat: p.lat, lng: p.lng, place_id: null, address: p.address, rating: null,
        }));
      }
      toast(`已匯入 ${picked.length} 個地點到備選池`, 'success');
      closeGList();
    }
    catch (error) {
      if (isSessionChangedError(error))
        return;
      toast('匯入失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };
  // Add Bucket Item Modal
  const [isAddOpen, setAddOpen] = useState(false);
  const [bucketTitle, setBucketTitle] = useState('');
  const [bucketCategory, setBucketCategory] = useState<'accommodation' | 'attraction' | 'note'>('attraction');
  // Insert Itinerary Item Modal
  const [isInsertOpen, setInsertOpen] = useState(false);
  const [insertDay, setInsertDay] = useState(1);
  const [insertTime, setInsertTime] = useState('08:00');
  const [insertTitle, setInsertTitle] = useState('');
  const [activeDrag, setActiveDrag] = useState<{
    kind: 'bucket';
    item: BucketItem;
  } | {
    kind: 'itin';
    item: ItineraryItem;
  } | null>(null);
  // P5d: 行程卡編輯 Modal
  const [editingItin, setEditingItin] = useState<ItineraryItem | null>(null);
  const [itinTime, setItinTime] = useState('08:00');
  const [itinTitle, setItinTitle] = useState('');
  const [itinTransport, setItinTransport] = useState('交通未定');
  const [itinNote, setItinNote] = useState('');
  const [itinCoord, setItinCoord] = useState<PlaceCoord | null>(null);
  const openEditItin = (item: ItineraryItem) => {
    setEditingItin(item);
    setItinTime(item.start_time?.substring(0, 5) || '');
    setItinTitle(item.location);
    setItinTransport(item.transport_type || '機車');
    setItinNote(item.note || '');
    setItinCoord(item.lat != null && item.lng != null ? { lat: item.lat, lng: item.lng, placeId: item.place_id ?? null } : null);
  };
  const submitEditItin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!writesAllowed.current)
      return;
    if (!editingItin || !itinTitle)
      return;
    try {
      await updateItineraryItem.mutateAsync({
        id: editingItin.id,
        data: {
          start_time: itinTime || null, location: itinTitle, transport_type: itinTransport, note: itinNote || null,
          lat: itinCoord?.lat ?? null, lng: itinCoord?.lng ?? null, place_id: itinCoord?.placeId ?? null,
        },
      });
      setEditingItin(null);
      toast('行程已更新', 'success');
    }
    catch (error) {
      if (isSessionChangedError(error))
        return;
      toast('更新失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };
  // P5d: 備選池卡編輯 Modal
  const [editingBucket, setEditingBucket] = useState<BucketItem | null>(null);
  const [bEditTitle, setBEditTitle] = useState('');
  const [bEditCategory, setBEditCategory] = useState<BucketItem['category']>('attraction');
  const [bEditNote, setBEditNote] = useState('');
  const [bEditLink, setBEditLink] = useState('');
  const [bEditPrice, setBEditPrice] = useState('');
  const openEditBucket = (item: BucketItem) => {
    setEditingBucket(item);
    setBEditTitle(item.title);
    setBEditCategory(item.category);
    setBEditNote(item.note || '');
    setBEditLink(item.link || '');
    setBEditPrice(item.price != null ? String(item.price) : '');
  };
  const submitEditBucket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!writesAllowed.current)
      return;
    if (!editingBucket || !bEditTitle)
      return;
    try {
      await updateBucketItem.mutateAsync({
        id: editingBucket.id,
        data: {
          title: bEditTitle, category: bEditCategory, note: bEditNote || null, link: bEditLink || null,
          price: bEditPrice.trim() !== '' && !Number.isNaN(Number(bEditPrice)) ? Number(bEditPrice) : null,
        },
      });
      setEditingBucket(null);
      toast('備選項目已更新', 'success');
    }
    catch (error) {
      if (isSessionChangedError(error))
        return;
      toast('更新失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };
  const handleDeleteBucket = async (item: BucketItem) => {
    if (!writesAllowed.current)
      return;
    const ok = await confirmInSession(() => confirm({ message: `確定刪除備選項目「${item.title}」嗎？`, confirmText: '刪除', danger: true }));
    if (!ok || !writesAllowed.current)
      return;
    removeBucketItem.mutate(item.id, {
      onSuccess: () => toast('已刪除', 'info'),
      onError: (err) => toast('刪除失敗：' + (err instanceof Error ? err.message : '未知錯誤'), 'error'),
    });
  };
  const mouseSensor = useSensor(MouseSensor, { activationConstraint: { distance: 5 } });
  const touchSensor = useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } });
  const sensors = useSensors(mouseSensor, touchSensor);
  const days = useMemo(() => {
    if (!tripInfo?.start_date || !tripInfo?.end_date)
      return [1];
    const start = new Date(tripInfo.start_date);
    const end = new Date(tripInfo.end_date);
    const diffTime = Math.abs(end.getTime() - start.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
    const daysArr = Array.from({ length: diffDays }, (_, i) => showDayZero ? i : i + 1);
    return daysArr;
  }, [tripInfo, showDayZero]);
  const timeSlots = useMemo(() => {
    const slots = [];
    for (let h = startHour; h <= endHour; h++) {
      slots.push(`${h.toString().padStart(2, '0')}:00`);
      if (h !== endHour) {
        slots.push(`${h.toString().padStart(2, '0')}:30`);
      }
    }
    return slots;
  }, [startHour, endHour]);
  const getDayDate = (dayNum: number) => {
    if (!tripInfo?.start_date)
      return '';
    const date = new Date(`${tripInfo.start_date}T12:00:00`);
    date.setDate(date.getDate() + dayNum - (showDayZero ? 0 : 1));
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    return `${date.getMonth() + 1}/${date.getDate()}（${weekdays[date.getDay()]}）`;
  };
  const getSlotItems = (day: number, slot: string) => {
    return itinerary.filter(i => {
      if (i.day !== day)
        return false;
      if (!i.start_time)
        return false;
      const t = i.start_time;
      const m = parseInt(t.substring(3, 5), 10);
      const mappedTime = `${t.substring(0, 2)}:${m < 30 ? '00' : '30'}`;
      return mappedTime === slot;
    });
  };
  const getSlotHeight = (slot: string) => Math.max(52, ...days.map(day => getSlotItems(day, slot).length * 68 + 4));

  const handleDragStart = (event: {
    active: {
      data: {
        current?: {
          type?: string;
          item?: unknown;
        };
      };
    };
  }) => {
    if (!writesAllowed.current)
      return;
    const data = event.active.data.current;
    if ((data?.type === 'BucketItem' || data?.type === 'PretripCandidate'))
      setActiveDrag({ kind: 'bucket', item: data.item as BucketItem });
    else if (data?.type === 'ItineraryCard')
      setActiveDrag({ kind: 'itin', item: data.item as ItineraryItem });
  };
  // 與 getSlotItems 相同的取整規則：判斷「拖回原格」用
  const slotOf = (t: string | null) => {
    if (!t)
      return '時間未定';
    const time = t;
    const m = parseInt(time.substring(3, 5), 10);
    return `${time.substring(0, 2)}:${m < 30 ? '00' : '30'}`;
  };
  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDrag(null);
    if (!writesAllowed.current)
      return;
    const { active, over } = event;
    if (!over)
      return;
    const activeType = active.data.current?.type;
    // P5d: 行程卡拖回備選池 → 退回備選
    if (over.id === 'bucket-pool' && activeType === 'ItineraryCard') {
      const item = active.data.current?.item as ItineraryItem;
      unassignItinerary.mutate(item, {
        onSuccess: () => toast(`「${item.location}」已退回備選池`, 'success'),
        onError: (err) => toast('退回失敗: ' + (err instanceof Error ? err.message : '未知錯誤'), 'error'),
      });
      return;
    }
    if (!over.id.toString().startsWith('cell-'))
      return;
    const cellDay = over.data.current?.day;
    const cellTime = over.data.current?.time;
    if (cellDay === undefined || !cellTime)
      return;
    // 備選池 → 行程格（原有行為）
    if (activeType === 'BucketItem') {
      const bucketItem = bucketList.find(b => `bucket-${b.id}` === active.id);
      if (!bucketItem)
        return;
      assignBucket.mutate({ bucketItem, day: cellDay, time: cellTime }, {
        onSuccess: () => toast('行程已建立', 'success'),
        onError: (err) => toast('指派失敗: ' + (err instanceof Error ? err.message : '未知錯誤'), 'error'),
      });
      return;
    }
    // P5d: 行程卡拖到別格 → 改天/改時間
    if (activeType === 'ItineraryCard') {
      const item = active.data.current?.item as ItineraryItem;
      if (item.day === cellDay && slotOf(item.start_time) === cellTime)
        return; // 原格，不動
      moveItinerary.mutate({ id: item.id, day: cellDay, time: cellTime }, {
        onError: (err) => toast('移動失敗: ' + (err instanceof Error ? err.message : '未知錯誤'), 'error'),
      });
    }
  };
  const handleRemoveItinerary = (id: string) => {
    if (!writesAllowed.current)
      return;
    removeItinerary.mutate(id, {
      onError: (error) => toast('刪除失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error'),
    });
  };
  const handleAddBucketItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!writesAllowed.current)
      return;
    if (!bucketTitle)
      return;
    try {
      await addBucket.mutateAsync({ trip_id: tripId, category: bucketCategory, title: bucketTitle });
      setBucketTitle('');
      setAddOpen(false);
      toast('已新增至備選池', 'success');
    }
    catch (error) {
      if (isSessionChangedError(error))
        return;
      toast('新增失敗', 'error');
    }
  };
  const openInsertModal = (day: number, timeStr: string) => {
    setInsertDay(day);
    setInsertTime(timeStr);
    setInsertTitle('');
    setInsertOpen(true);
  };
  const submitInsertModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!writesAllowed.current)
      return;
    if (!insertTitle)
      return;
    try {
      await insertItinerary.mutateAsync({ day: insertDay, time: insertTime, title: insertTitle });
      setInsertTitle('');
      setInsertOpen(false);
      toast('行程已新增', 'success');
    }
    catch (error) {
      if (isSessionChangedError(error))
        return;
      toast('新增失敗', 'error');
    }
  };
  if ((tripQuery.error && !tripInfo) || (planQuery.error && !planData))
    return <QueryError
      error={tripQuery.error || planQuery.error}
      message="規劃資料載入失敗，請重試"
      onRetry={() => { void tripQuery.refetch(); void planQuery.refetch(); }}
    />;
  if (tripQuery.isLoading || planQuery.isLoading)
    return <p role="status" className="p-6">載入規劃資料中…</p>;
  return (
    // h-dvh：鎖定視窗高度，行程表/備選池只在自己面板內捲動，地圖不跟著跑
    <div
      className="plan-page bg-surface h-dvh flex flex-col font-sans overflow-hidden"
      style={{ color: 'var(--color-ink)' }}
    >
      <Sidebar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} currentPage="plan" />

      {planError && (<div
        role="alert"
        className="p-3 border-b border-[var(--color-border)] bg-[var(--color-primary-soft)] text-sm flex-shrink-0"
      >
        規劃資料更新失敗，已保留草稿；重試成功前暫停編輯與儲存。
        <button className="ml-3 font-bold text-[var(--color-ink)]" onClick={() => retryPlan()}>重試</button>
      </div>)}
      <header className="plan-header">
        <button aria-label="開啟選單" onClick={() => setSidebarOpen(true)} className="ui-icon-btn">
          <Menu aria-hidden="true" />
        </button>
        <div className="plan-title">
          <h1 aria-label="行事曆規畫模式 (Beta)：行程規劃">行程規劃</h1>
          <p>{tripInfo?.name}</p>
        </div>
        {DESTINATIONS && !settingsOpen && <label className="plan-destination-chip" data-empty={!destinations.query.data?.segments.length}>
          <MapPin aria-hidden="true" size={18} />
          <select
            aria-label="目前目的地"
            className="plan-destination-select"
            value={destinations.index}
            onChange={e => destinations.select(Number(e.target.value))}
          >
            {destinations.query.data?.segments.length ? destinations.query.data.segments.map((s, i) => <option key={i} value={i}>{s.country}／{s.city}</option>) : <option value="0">尚未設定</option>}
          </select>
        </label>}
        <Button
          variant="secondary"
          className="plan-header-icon"
          disabled={planError}
          onClick={() => setTransportOpen(true)}
          title="設定這趟旅程的主要交通工具（新行程卡預設值）"
          icon={<Navigation aria-hidden="true" />}
        >
          <span className="plan-action-label">主要交通：{defaultTransport}</span>
        </Button>
        <Button
          variant="ghost"
          className="plan-header-icon"
          icon={<Settings2 aria-hidden="true" />}
          onClick={() => setSettingsOpen(true)}
        >
          <span className="plan-action-label">設定</span>
        </Button>
        <Button className="plan-save" icon={<CheckCircle2 aria-hidden="true" />} onClick={() => router.push(`/trip/${tripId}`)}>儲存並檢視</Button>
      </header>
      <Modal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} title="規劃設定">
        <div className="plan-settings space-y-4">
          <label className="plan-check">
            <input
              type="checkbox"
              disabled={planError || (DESTINATIONS && (!destinations.query.data || destinations.mutation.isPending || ['completed', 'archived'].includes(tripInfo?.manual_lifecycle ?? tripInfo?.lifecycle ?? '')))}
              checked={showDayZero}
              onChange={e => handleToggleDayZero(e.target.checked)}
            />
            從 Day 0 開始計算
          </label>
          {DESTINATIONS && tripId && <DestinationPanel
            trip={tripId}
            start={tripInfo?.start_date}
            end={tripInfo?.end_date}
            writable={!planError && !['completed', 'archived'].includes(tripInfo?.manual_lifecycle ?? tripInfo?.lifecycle ?? 'planning')}
            showSelector
          />}
          {tripId && <PreferencesPanel
            trip={tripId}
            writable={!planError && !['completed', 'archived'].includes(tripInfo?.manual_lifecycle ?? tripInfo?.lifecycle ?? 'planning')}
          />}
        </div>
      </Modal>
      <div className="ui-segment plan-phone-tabs" role="tablist" aria-label="規劃檢視">
        {[['vote', '候選與投票'], ['board', '行程表'], ['map', '地圖']].map(([key, label]) => <button
          key={key}
          role="tab"
          aria-controls={key === 'vote' ? 'plan-vote' : `plan-${key}`}
          aria-selected={phoneView === key}
          onClick={() => { setPhoneView(key); requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))); }}
        >{label}</button>)}
      </div>

      <fieldset disabled={planError} className="border-0 p-0 m-0 min-w-0 flex-1 min-h-0 flex flex-col">
        <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
          <div ref={panels.containerRef} className="flex-1 min-h-0 overflow-x-auto flex">
            <div
              style={panels.style}
              data-phone-view={phoneView}
              className="plan-panels flex-1 min-w-0 flex flex-col lg:flex-row overflow-x-hidden overflow-y-auto lg:overflow-hidden"
            >
              {/* 常駐地圖：可調整寬高，搜尋／探索附近／定位維持原有行為。 */}
              <div id="plan-map" role="tabpanel" aria-label="地圖" data-plan-map className="plan-map-panel relative min-w-0">
                <PlanMapPanel
                  key={destinations.segment ? JSON.stringify(destinations.segment) : 'default'}
                  destination={destinations.segment}
                  tripId={tripId as string}
                  itinerary={itinerary}
                  bucketList={bucketList}
                  locateTarget={locateTarget}
                  onClearLocate={() => setLocateTarget(null)}
                />
              </div>
              {resizeHandle('map')}
              {resizeHandle('mobile')}
              {/* Spreadsheet Board（右側視窗化，內部捲動） */}
              {/* 手機文字換行或放大地圖時，保留表頭下方的操作空間；不足時由面板區捲動。 */}
              <div
                id="plan-board"
                role="tabpanel"
                aria-label="行程表"
                ref={boardRef}
                className="plan-board-scroll flex-1 min-h-64 lg:min-h-0 min-w-0 lg:min-w-[320px] overflow-auto custom-scrollbar bg-[var(--color-bg-page)] p-3"
              >
                {itinerary.some(i => !i.start_time) && <section aria-label="時間未定行程" className="mb-3 rounded-xl border border-[var(--color-border)] p-3">
                  <h3>時間未定</h3>
                  {itinerary.filter(i => !i.start_time).map(item => <div key={item.id}>
                    <p>Day {item.day}</p>
                    <DraggableItineraryCard item={item} timeStr="時間未定" onRemove={handleRemoveItinerary} onEdit={openEditItin} />
                  </div>)}
                </section>}

                <div
                  className="bg-surface border text-[var(--color-ink)] border-[var(--color-border)] rounded-xl shadow-sm flex flex-col w-max"
                >
                  {/* Header Row (Days)：sticky top；z 要壓過時間欄（z-30）與格內元素 */}
                  <div className="flex border-b border-[var(--color-border)] bg-[var(--color-bg-page)] sticky top-0 z-40">
                    {/* 左上角落格：跟時間欄一起凍結在左側 */}
                    <div
                      className="w-20 border-r border-[var(--color-border)] flex-shrink-0 flex items-center justify-center sticky left-0 z-10 bg-[var(--color-bg-page)]"
                    >
                      <Clock className="w-5 h-5 text-[var(--color-ink-subtle)]" />
                    </div>
                    {days.map(d => (<div
                      key={d}
                      className="w-48 border-r border-[var(--color-border)] flex-shrink-0 p-3 flex flex-col items-center justify-center"
                    >
                      <span className="text-sm font-bold text-[var(--color-ink)]">Day {d}</span>
                      <span className="text-[10px] text-[var(--color-ink-muted)] font-bold mt-0.5">{getDayDate(d)}</span>
                    </div>))}
                  </div>
                  {/* Grid Body */}
                  <div className="flex relative">
                    {/* Y-Axis: Time Slots（sticky left：水平捲到 Day 3 也對得到時間） */}
                    <div className="w-20 flex-shrink-0 bg-surface sticky left-0 z-30 flex flex-col border-r border-[var(--color-border)]">
                      <div className="h-8 flex border-b border-[var(--color-border)] bg-[var(--color-bg-page)]">
                        <button
                          onClick={() => setStartHour(Math.max(0, startHour - 1))}
                          className="flex-1 hover:bg-[var(--color-primary-soft)] flex items-center justify-center text-[var(--color-ink-muted)] transition-colors"
                          title="增加更早時間"
                        >
                          <ChevronUp className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setStartHour(Math.min(23, startHour + 1))}
                          className="flex-1 hover:bg-[var(--color-primary-soft)] flex items-center justify-center text-[var(--color-ink-muted)] transition-colors border-l border-[var(--color-border)]"
                          title="刪除時間列"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      {timeSlots.map(t => (<div
                        key={t}
                        style={{ height: getSlotHeight(t) }}
                        className="plan-time-label border-b border-[var(--color-border)] flex items-start justify-center p-2"
                      >
                        <span className="text-[10px] font-mono font-bold text-[var(--color-ink-muted)]">{t}</span>
                      </div>))}
                      <div className="h-8 flex border-b border-[var(--color-border)] bg-[var(--color-bg-page)]">
                        <button
                          onClick={() => setEndHour(Math.max(0, endHour - 1))}
                          className="flex-1 hover:bg-[var(--color-primary-soft)] flex items-center justify-center text-[var(--color-ink-muted)] transition-colors border-r border-[var(--color-border)]"
                          title="刪除時間列"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => setEndHour(Math.min(23, endHour + 1))}
                          className="flex-1 hover:bg-[var(--color-primary-soft)] flex items-center justify-center text-[var(--color-ink-muted)] transition-colors"
                          title="增加更晚時間"
                        >
                          <ChevronDown className="w-4 h-4" />
                        </button>
                      </div>
                      {/* Placeholder for Accommodation row */}
                      <div
                        className="flex-1 min-h-[120px] bg-surface border-r border-[var(--color-border)] border-b border-[var(--color-border)]"
                      ></div>
                    </div>
                    {/* Columns */}
                    {days.map(d => (<div key={d} className="w-48 flex-shrink-0 flex flex-col bg-surface">
                      <div className="h-8 border-b border-r border-[var(--color-border)] bg-[var(--color-bg-page)]"></div>
                      {timeSlots.map(t => (<DroppableTimeCell
                        key={`${d}-${t}`}
                        dayNum={d}
                        timeStr={t}
                        height={getSlotHeight(t)}
                        items={getSlotItems(d, t)}
                        onRemoveItem={handleRemoveItinerary}
                        onInsert={openInsertModal}
                        onEditItem={openEditItin}
                      />))}
                      {travelEnabled && tripInfo?.legacy_eligible === false ? <a className="block p-3 underline" href={`/trip/${tripId}/wallet`}>管理多晚住宿與換宿</a> : <AccommodationCell
                        day={d}
                        data={accommodations.find(a => a.day === d)}
                        tripId={tripId as string}
                        disabled={planError}
                      />}
                      <div className="h-8 bg-[var(--color-bg-page)] border-r border-[var(--color-border)] border-b"></div>
                    </div>))}
                  </div>
                </div>
              </div>
              {resizeHandle('bucket')}
              {/* Bucket List Sidebar (Right) */}
              <div
                id="plan-vote"
                tabIndex={-1}
                className="plan-bucket-panel w-full h-56 lg:h-auto bg-[var(--color-bg-page)] border-t lg:border-t-0 lg:border-l border-[var(--color-border)] flex flex-col flex-shrink-0 shadow-[-10px_0_30px_rgba(0,0,0,0.02)] z-10"
              >
                {newPretrip && tripInfo ? <PretripPanel trip={tripInfo} disabled={planError} showDayZero={showDayZero} /> : <>
                  <div
                    className="p-4 border-b border-[var(--color-border)] bg-surface flex justify-between items-center z-10 shadow-sm relative"
                  >
                    <div>
                      <h3 className="font-bold text-[var(--color-ink)] flex items-center gap-2">
                        <Navigation className="w-4 h-4 text-[var(--color-primary)]" />
                        備選池</h3>
                      <p className="text-[11px] text-[var(--color-ink-muted)] font-bold mt-1 tracking-normal">拖曳項目至行程表</p>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => setImportOpen(true)}
                        className="w-8 h-8 flex items-center justify-center bg-surface border border-[var(--color-border)] text-[var(--color-ink)] rounded-lg shadow-sm hover:bg-[var(--color-primary-soft)] transition"
                        title="從探索清單匯入"
                      >
                        <Compass className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setGListOpen(true)}
                        className="w-8 h-8 flex items-center justify-center bg-surface border border-[var(--color-border)] text-[var(--color-ink)] rounded-lg shadow-sm hover:bg-[var(--color-primary-soft)] transition"
                        title="匯入 Google 地圖清單"
                      >
                        <ListPlus className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setAddOpen(true)}
                        className="w-8 h-8 flex items-center justify-center bg-[var(--color-action)] text-[var(--color-on-action)] rounded-lg shadow-sm hover:bg-[var(--color-action-hover)] transition"
                        title="手動新增"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <BucketPoolDropZone>
                    <p className="text-[11px] text-[var(--color-ink-muted)] font-bold mb-3 px-1">行程卡也可以拖回這裡退回備選</p>
                    <div className="mb-6">
                      <h4 className="text-xs font-bold text-[var(--color-ink-muted)] tracking-normal mb-2 px-1">景點 / 美食</h4>
                      {bucketList.filter(b => b.category === 'attraction').map(item => (<DraggableBucketItem
                        key={item.id}
                        item={item}
                        onLocate={openLocate}
                        onEdit={openEditBucket}
                        onDelete={handleDeleteBucket}
                      />))}
                    </div>
                    <div className="mb-6">
                      <h4 className="text-xs font-bold text-[var(--color-ink-muted)] tracking-normal mb-2 px-1">住宿</h4>
                      {bucketList.filter(b => b.category === 'accommodation').map(item => (<DraggableBucketItem
                        key={item.id}
                        item={item}
                        onLocate={openLocate}
                        onEdit={openEditBucket}
                        onDelete={handleDeleteBucket}
                      />))}
                    </div>
                  </BucketPoolDropZone>
                </>}
              </div>
            </div>
          </div>
          {/* Drag Overlay for smooth Visual Feedback */}
          <DragOverlay>
            {activeDrag?.kind === 'bucket' ? (<div
              className="p-3 bg-surface border-2 border-[var(--color-primary)] rounded-xl shadow-2xl flex items-start gap-2 rotate-3 scale-105 opacity-90 w-48"
            >
              <GripVertical className="w-4 h-4 text-[var(--color-ink-subtle)] mt-1 flex-shrink-0" />
              <div>
                <h4 className="font-bold text-sm text-[var(--color-ink)]">{activeDrag.item.title}</h4>
              </div>
            </div>) : activeDrag?.kind === 'itin' ? (<div
              className="p-2 bg-surface border-2 border-[var(--color-primary)] rounded-lg shadow-2xl rotate-3 scale-105 opacity-90 w-40"
            >
              <span className="plan-stop-time">
                {activeDrag.item.start_time?.substring(0, 5)}
              </span>
              <h4 className="font-bold text-[11px] text-[var(--color-ink)] leading-tight mt-1">{activeDrag.item.location}</h4>
            </div>) : null}
          </DragOverlay>
        </DndContext>
        {/* Add Bucket Item Modal */}
        <Modal isOpen={isAddOpen} onClose={() => setAddOpen(false)} title="新增至備選池">
          <form onSubmit={handleAddBucketItem}>
            <div className="space-y-4">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setBucketCategory('attraction')}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all ${bucketCategory === 'attraction' ? 'bg-[var(--color-action)] text-[var(--color-on-action)]' : 'bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)]'}`}
                >景點/美食</button>
                <button
                  type="button"
                  onClick={() => setBucketCategory('accommodation')}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all ${bucketCategory === 'accommodation' ? 'bg-[var(--color-action)] text-[var(--color-on-action)]' : 'bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)]'}`}
                >住宿</button>
              </div>
              <input
                value={bucketTitle}
                onChange={e => setBucketTitle(e.target.value)}
                placeholder="名稱 (例如: 春水堂)"
                className="w-full bg-[var(--color-bg-page)] p-4 rounded-xl outline-none font-bold focus:ring-2 focus:ring-[var(--color-primary)]"
                autoFocus
              />
              <button
                type="submit"
                className="w-full py-4 bg-[var(--color-action)] text-[var(--color-on-action)] rounded-xl font-bold shadow-lg hover:bg-[var(--color-action-hover)]"
              >新增</button>
            </div>
          </form>
        </Modal>
        {/* Insert Event Modal */}
        <Modal isOpen={isInsertOpen} onClose={() => setInsertOpen(false)} title="安插行程">
          <form onSubmit={submitInsertModal}>
            <div className="space-y-4">
              <div
                className="bg-[var(--color-primary-soft)]/60 p-3 rounded-xl border border-[var(--color-border-strong)] flex items-center justify-between text-xs font-bold text-[var(--color-ink)]"
              >
                <span>Day {insertDay}</span>
                <span className="font-mono bg-[var(--color-primary-soft)] px-2 py-1 rounded-lg">{insertTime}</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="time"
                  value={insertTime}
                  onChange={e => setInsertTime(e.target.value)}
                  className="bg-[var(--color-bg-page)] p-4 rounded-xl outline-none font-bold font-mono focus:ring-2 focus:ring-[var(--color-primary)] w-1/3"
                />
                <input
                  value={insertTitle}
                  onChange={e => setInsertTitle(e.target.value)}
                  placeholder="行程名稱"
                  className="w-2/3 bg-[var(--color-bg-page)] p-4 rounded-xl outline-none font-bold focus:ring-2 focus:ring-[var(--color-primary)]"
                  autoFocus
                />
              </div>
              <button
                type="submit"
                className="w-full py-4 bg-[var(--color-action)] text-[var(--color-on-action)] rounded-xl font-bold hover:bg-[var(--color-action-hover)]"
              >儲存</button>
            </div>
          </form>
        </Modal>
        {/* 從探索清單匯入 Modal */}
        <Modal isOpen={isImportOpen} onClose={() => setImportOpen(false)} title="從探索清單匯入">
          <div className="space-y-2 max-h-[60vh] overflow-y-auto custom-scrollbar">
            {wishPlaces.length === 0 && (<p className="text-sm text-[var(--color-ink-muted)] font-bold text-center py-8">
              探索清單還是空的——側欄「探索清單」可以開始收藏地點
            </p>)}
            {wishPlaces.map(p => {
              const st = wishStatus(p);
              const added = !!p.place_id && bucketPlaceIds.has(p.place_id);
              const gone = st === 'expired' || st === 'closed';
              return (<div
                key={p.id}
                className={`flex items-center gap-2 p-3 bg-surface border border-[var(--color-border-hairline)] rounded-xl ${gone ? 'opacity-60' : ''}`}
              >
                <div className="flex-1 min-w-0">
                  <h4 className="font-bold text-sm text-[var(--color-ink)] flex items-center gap-1.5">
                    <span className="truncate">{p.title}</span>
                    {p.rating != null && <span className="flex items-center gap-0.5 text-xs text-[var(--tint-e-ink)] font-bold flex-shrink-0">
                      <Star className="w-3 h-3 fill-[var(--tint-e)] text-[var(--tint-e-ink)]" />
                      {p.rating}</span>}
                    {p.lat != null && <MapPin className="w-3 h-3 text-[var(--color-primary)] flex-shrink-0" />}
                  </h4>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    {gone && <span className="text-[11px] font-bold text-[var(--color-danger-ink)]">{st === 'expired' ? '已結束' : '已歇業'}</span>}
                    {p.address && <span className="text-xs text-[var(--color-ink-muted)] truncate">{p.address}</span>}
                  </div>
                </div>
                <button
                  onClick={() => importWish(p)}
                  disabled={added || addBucket.isPending}
                  className={`flex-shrink-0 text-xs font-bold px-3 py-1.5 rounded-lg transition-all ${added ? 'bg-[var(--color-primary-soft)] text-[var(--color-ink)] cursor-default'
                    : 'bg-[var(--color-action)] text-[var(--color-on-action)] hover:bg-[var(--color-action-hover)] active:scale-95 disabled:opacity-50'}`}
                >
                  {added ? '✓ 已在池中' : '加入'}
                </button>
              </div>);
            })}
          </div>
        </Modal>
        {/* p10：主要交通工具 Modal */}
        <Modal
          isOpen={isTransportOpen}
          onClose={() => { setTransportOpen(false); setApplyTransportToExisting(false); }}
          title="主要交通工具"
        >
          <div className="space-y-4">
            <p className="text-[11px] text-[var(--color-ink-muted)] font-bold leading-relaxed">
              之後拖入或新增的行程卡都會預設這個交通工具（個別卡片仍可在編輯時改）
            </p>
            <label
              className="flex items-center gap-2 cursor-pointer text-xs font-bold text-[var(--color-ink)] bg-[var(--color-bg-page)] p-3.5 rounded-xl border border-[var(--color-border)] hover:bg-[var(--color-primary-soft)] transition-colors"
            >
              <input
                type="checkbox"
                checked={applyTransportToExisting}
                onChange={e => setApplyTransportToExisting(e.target.checked)}
                className="w-4 h-4 accent-[var(--color-primary)]"
              />
              同時套用到現有的 {itinerary.length} 張行程卡
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['交通未定', '機車', '汽車', '火車', '高鐵', '步行'] as const).map(t => (<button
                key={t}
                onClick={() => pickTransport(t)}
                disabled={setDefaultTransport.isPending}
                className={`flex items-center justify-center gap-2 p-4 rounded-xl font-bold text-sm transition-all disabled:opacity-50 ${defaultTransport === t
                  ? 'bg-[var(--color-action)] text-[var(--color-on-action)] shadow-md'
                  : 'bg-[var(--color-bg-page)] text-[var(--color-ink)] border border-[var(--color-border)] hover:bg-[var(--color-primary-soft)]'}`}
              >
                <Navigation aria-hidden="true" />
                {t}
              </button>))}
            </div>
          </div>
        </Modal>
        {/* 匯入 Google 地圖清單 Modal */}
        <Modal isOpen={isGListOpen} onClose={closeGList} title="匯入 Google 地圖清單">
          <div className="space-y-4">
            <p className="text-[11px] text-[var(--color-ink-muted)] font-bold leading-relaxed">
              在 Google Maps 打開你的「已儲存清單」→ 分享 → 複製連結貼到這裡（清單要設為公開分享）
            </p>
            <div className="flex gap-2">
              <input
                value={glistUrl}
                onChange={e => setGlistUrl(e.target.value)}
                placeholder="https://maps.app.goo.gl/…"
                className="flex-1 min-w-0 bg-[var(--color-bg-page)] p-3.5 rounded-xl outline-none text-xs font-mono font-bold focus:ring-2 focus:ring-[var(--color-primary)] transition-all"
              />
              <button
                onClick={parseGList}
                disabled={glistLoading}
                className="flex-shrink-0 px-4 py-3.5 bg-[var(--color-action)] text-[var(--color-on-action)] rounded-xl font-bold text-xs hover:bg-[var(--color-action-hover)] disabled:opacity-50 transition"
              >
                {glistLoading ? '解析中…' : '解析'}
              </button>
            </div>

            {glistResult && (<>
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-sm text-[var(--color-ink)] truncate">{glistResult.title}</h4>
                <button
                  onClick={() => setGlistChecked(prev => prev.every(Boolean) ? prev.map(() => false) : prev.map(() => true))}
                  className="flex-shrink-0 text-xs font-bold text-[var(--color-ink)] px-2 py-1 rounded-lg hover:bg-[var(--color-primary-soft)] transition"
                >
                  {glistChecked.every(Boolean) ? '全部取消' : '全選'}
                </button>
              </div>
              <div className="space-y-1.5 max-h-[40vh] overflow-y-auto custom-scrollbar">
                {glistResult.places.map((p, i) => {
                  const dup = bucketTitles.has(p.name);
                  return (<label
                    key={i}
                    className={`flex items-center gap-2.5 p-3 bg-surface border border-[var(--color-border-hairline)] rounded-xl cursor-pointer hover:border-[var(--color-border-brand)] transition ${dup ? 'opacity-60' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={glistChecked[i] ?? false}
                      onChange={() => setGlistChecked(prev => prev.map((c, j) => j === i ? !c : c))}
                      className="w-4 h-4 accent-[var(--color-primary)] flex-shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-xs text-[var(--color-ink)] truncate flex items-center gap-1.5">
                        <span className="truncate">{p.name}</span>
                        {p.lat != null && <MapPin className="w-3 h-3 text-[var(--color-primary)] flex-shrink-0" />}
                        {dup && <span className="text-[11px] font-bold text-[var(--color-ink-muted)] flex-shrink-0">已在池中</span>}
                      </p>
                      {p.address && <p className="text-xs text-[var(--color-ink-muted)] truncate mt-0.5">{p.address}</p>}
                    </div>
                  </label>);
                })}
              </div>
              <button
                onClick={importGList}
                disabled={addBucket.isPending}
                className="w-full py-4 bg-[var(--color-action)] text-[var(--color-on-action)] rounded-xl font-bold shadow-lg hover:bg-[var(--color-action-hover)] disabled:opacity-50 transition"
              >
                {addBucket.isPending ? '匯入中…' : `匯入 ${glistChecked.filter(Boolean).length} 個地點`}
              </button>
            </>)}
          </div>
        </Modal>
        {/* P5d: 行程卡編輯 Modal */}
        <Modal isOpen={!!editingItin} onClose={() => setEditingItin(null)} title="編輯行程">
          <form onSubmit={submitEditItin}>
            <div className="space-y-4">
              <div
                className="bg-[var(--color-primary-soft)]/60 p-3 rounded-xl border border-[var(--color-border-strong)] text-xs font-bold text-[var(--color-ink)]"
              >
                Day {editingItin?.day}
              </div>
              <div className="flex gap-2">
                <input
                  aria-label="行程開始時間（可留空）"
                  type="time"
                  value={itinTime}
                  onChange={e => setItinTime(e.target.value)}
                  className="bg-[var(--color-bg-page)] p-4 rounded-xl outline-none font-bold font-mono focus:ring-2 focus:ring-[var(--color-primary)] w-1/3"
                />
                <input
                  value={itinTitle}
                  onChange={e => setItinTitle(e.target.value)}
                  placeholder="行程名稱"
                  className="w-2/3 bg-[var(--color-bg-page)] p-4 rounded-xl outline-none font-bold focus:ring-2 focus:ring-[var(--color-primary)]"
                />
              </div>
              <PlaceLocateField query={itinTitle} value={itinCoord} onChange={setItinCoord} />
              <select
                aria-label="交通方式"
                value={itinTransport}
                onChange={e => setItinTransport(e.target.value)}
                className="w-full bg-[var(--color-bg-page)] p-4 rounded-xl outline-none font-bold appearance-none"
              >
                <option>交通未定</option>
                <option>機車</option>
                <option>汽車</option>
                <option>火車</option>
                <option>高鐵</option>
                <option>步行</option>
              </select>
              <textarea
                value={itinNote}
                onChange={e => setItinNote(e.target.value)}
                className="w-full bg-[var(--color-bg-page)] p-4 rounded-xl h-20 outline-none resize-none font-medium focus:ring-2 focus:ring-[var(--color-primary)]"
                placeholder="備註..."
              />
              <button
                type="submit"
                disabled={updateItineraryItem.isPending}
                className="w-full py-4 bg-[var(--color-action)] text-[var(--color-on-action)] rounded-xl font-bold shadow-lg hover:bg-[var(--color-action-hover)] disabled:opacity-50"
              >儲存</button>
            </div>
          </form>
        </Modal>
        {/* P5d: 備選池卡編輯 Modal */}
        <Modal isOpen={!!editingBucket} onClose={() => setEditingBucket(null)} title="編輯備選項目">
          <form onSubmit={submitEditBucket}>
            <div className="space-y-4">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setBEditCategory('attraction')}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all ${bEditCategory === 'attraction' ? 'bg-[var(--color-action)] text-[var(--color-on-action)]' : 'bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)]'}`}
                >景點/美食</button>
                <button
                  type="button"
                  onClick={() => setBEditCategory('accommodation')}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all ${bEditCategory === 'accommodation' ? 'bg-[var(--color-action)] text-[var(--color-on-action)]' : 'bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)]'}`}
                >住宿</button>
              </div>
              <input
                value={bEditTitle}
                onChange={e => setBEditTitle(e.target.value)}
                placeholder="名稱"
                className="w-full bg-[var(--color-bg-page)] p-4 rounded-xl outline-none font-bold focus:ring-2 focus:ring-[var(--color-primary)]"
              />
              <input
                value={bEditLink}
                onChange={e => setBEditLink(e.target.value)}
                placeholder="相關連結（可選）"
                className="w-full bg-[var(--color-bg-page)] p-3 rounded-xl outline-none text-xs font-mono font-bold focus:ring-2 focus:ring-[var(--color-primary)]"
              />
              <input
                value={bEditPrice}
                onChange={e => setBEditPrice(e.target.value)}
                inputMode="decimal"
                placeholder="金額（可選）"
                className="w-full bg-[var(--color-bg-page)] p-3 rounded-xl outline-none text-xs font-bold focus:ring-2 focus:ring-[var(--color-primary)]"
              />
              <textarea
                value={bEditNote}
                onChange={e => setBEditNote(e.target.value)}
                className="w-full bg-[var(--color-bg-page)] p-4 rounded-xl h-20 outline-none resize-none font-medium focus:ring-2 focus:ring-[var(--color-primary)]"
                placeholder="備註（可選）"
              />
              {editingBucket?.address && <p className="text-xs text-[var(--color-ink-muted)] px-1 flex items-center gap-1">
                <MapPin className="w-3 h-3" />
                {editingBucket.address}</p>}
              <button
                type="submit"
                disabled={updateBucketItem.isPending}
                className="w-full py-4 bg-[var(--color-action)] text-[var(--color-on-action)] rounded-xl font-bold shadow-lg hover:bg-[var(--color-action-hover)] disabled:opacity-50"
              >儲存</button>
            </div>
          </form>
        </Modal>
      </fieldset>
    </div>);
}
