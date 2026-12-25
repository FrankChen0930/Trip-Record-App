'use client';
import { TodayCard } from '@/features/travel/TodayCard';
import { travelEnabled } from '@/features/travel/api';
import { membershipEnabled } from '@/features/management/hooks';

import { confirmInSession, isSessionChangedError } from '@/features/auth/sessionBoundary';
import QueryError from '@/components/QueryError';

import { useEffect, useState, useRef, useMemo, useSyncExternalStore } from 'react';
import { useAppTheme } from '@/features/theme/useAppTheme';
import { useTripPhotoCount, useTripFootprints } from '@/features/trips/hooks/useHomeTripStats';
import { getTripStatus, localToday, pickFeaturedTrip, timeGreeting, tripTotals } from '@/features/home/tripStats';
import { filterHomeTrips, homeAvailableGroups } from '@/features/home/tripVisibility';
import { tripGroupSelection } from '@/features/home/tripGroupSelection';
import { useDesktopHome } from '@/features/home/useDesktopHome';
import { HomeSky } from '@/features/home/components/HomeSky';
import { HomePostcard } from '@/features/home/components/HomePostcard';
import { HomeAurora } from '@/features/home/components/HomeAurora';
import '@/features/home/home.css';

import Sidebar from '@/components/Sidebar';
import BottomTabs from '@/components/BottomTabs';
import Modal from '@/components/Modal';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmDialog';
import { TripCardSkeleton } from '@/components/Skeleton';
import type { Trip } from '@/lib/types';
import { useTrips } from '@/features/trips/hooks/useTrips';
import { useSaveTrip, useDeleteTrip } from '@/features/trips/hooks/useTripMutations';
import { useGroups, useGroupMembers } from '@/features/groups/hooks/useGroups';
import { useCurrentMember } from '@/features/members/hooks/useCurrentMember';

const subscribeMounted = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;
const scrollBehavior = (): ScrollBehavior => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

export default function HomePage() {
  // 伺服器資料改由 feature hooks 提供
  const { data: trips = [], isLoading: loading, error: tripsError } = useTrips();
  const { data: groups = [], error: groupsError, isLoading: groupsLoading } = useGroups();
  const { data: groupMembers = [], error: groupMembersError, isLoading: groupMembersLoading } = useGroupMembers();
  const saveTrip = useSaveTrip();
  const deleteTrip = useDeleteTrip();
  const isUploading = saveTrip.isPending;
  const [coverFile, setCoverFile] = useState<File | null>(null);

  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [isModalOpen, setModalOpen] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [activeGroupFilter, setActiveGroupFilter] = useState<string | null>(null); // null = 全部
  const hasAutoJumped = useRef(false);
  const mounted = useSyncExternalStore(subscribeMounted, clientSnapshot, serverSnapshot);
  const { theme } = useAppTheme();
  const desktop = useDesktopHome();
  const today = localToday();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingVersion, setEditingVersion] = useState<number | undefined>(undefined);
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);

  const tripRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});
  const { toast } = useToast();
  const { confirm } = useConfirm();

  // 當前用戶所屬的群組
  const { myId, isAdmin } = useCurrentMember(); // p9：admin 看全部旅程/群組

  useEffect(() => {
    const handleScroll = () => setShowBackToTop(window.scrollY > 400);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // 用戶所屬群組 ID 列表
  const myGroupIds = useMemo(() => {
    if (!myId) return [];
    return groupMembers.filter(gm => gm.member_id === myId).map(gm => gm.group_id);
  }, [myId, groupMembers]);

  // Admin sees all; other members see their authorized groups.
  const filteredTrips = useMemo(() => filterHomeTrips(trips, { isAdmin, myId, myGroupIds }, activeGroupFilter, membershipEnabled),
    [trips, myId, isAdmin, myGroupIds, activeGroupFilter]);

  const visibleTripIds = filteredTrips.map(trip => trip.id);
  const photoCount = useTripPhotoCount(visibleTripIds);
  const footprints = useTripFootprints(visibleTripIds, mounted && desktop && theme === 'sky');
  const featured = pickFeaturedTrip(filteredTrips, today);

  // 等待主題與資料就緒後才尋找卡片，並於卸載或切換時取消捲動。
  useEffect(() => {
    if (hasAutoJumped.current || !mounted || loading || filteredTrips.length === 0) return;
    const activeTrip = filteredTrips.find(trip => getTripStatus(trip, today).type === 'active');
    if (!activeTrip) return;
    const timer = setTimeout(() => {
      const node = tripRefs.current[activeTrip.id];
      if (node) {
        node.scrollIntoView({ behavior: scrollBehavior(), block: 'center', inline: 'center' });
        hasAutoJumped.current = true;
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [loading, filteredTrips, mounted, today, theme]);

  // 可選群組（p9）：admin 全部；一般成員只有自己所屬的組；未驗證身分者無
  const availableGroups = useMemo(() => homeAvailableGroups(groups, { isAdmin, myId, myGroupIds }),
    [groups, myId, isAdmin, myGroupIds]);

  const canCreateTrip = !groupsLoading && !groupMembersLoading && !groupsError && !groupMembersError && (isAdmin || availableGroups.length > 0);
  const openCreateModal = () => {
    if (!canCreateTrip) return;
    closeModal();
    setSelectedGroupId(tripGroupSelection(isAdmin, availableGroups.map(group => group.id), null));
    setModalOpen(true);
  };
  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setCoverFile(file);
  };

  const handleSaveTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !startDate) { toast('請填寫旅程名稱與開始日期', 'warning'); return; }
    if (!isAdmin && (!selectedGroupId || !availableGroups.some(group => group.id === selectedGroupId))) {
      toast('請選擇你所屬的群組；如尚未加入群組，請聯絡管理員。', 'warning'); return;
    }
    const payload = {
      name, start_date: startDate, end_date: endDate || null,
      cover_url: coverUrl || null,
      group_id: selectedGroupId || null,
    };
    try {
      await saveTrip.mutateAsync({ id: editingId, payload, expectedVersion: editingVersion, coverFile, onTripSaved: setEditingId });
      toast(editingId ? '旅程變更已儲存' : '新旅程已開啟！', 'success');
      closeModal();
    } catch (error) {
      if (isSessionChangedError(error)) return;
      toast('儲存失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };

  const closeModal = () => {
    setModalOpen(false); setEditingId(null);
    setName(''); setStartDate(''); setEndDate(''); setCoverUrl(''); setCoverFile(null); setSelectedGroupId(null);
  };

  const openEditModal = (trip: Trip) => {
    setEditingId(trip.id); setEditingVersion(trip.version); setName(trip.name); setStartDate(trip.start_date);
    setEndDate(trip.end_date || ''); setCoverUrl(trip.cover_url || '');
    setSelectedGroupId(tripGroupSelection(isAdmin, availableGroups.map(group => group.id), trip.group_id || null)); setModalOpen(true);
  };

  const handleDeleteTrip = async (id: string) => {
    const ok = await confirmInSession(() => confirm({ message: '確定要徹底刪除這趟旅程紀錄嗎？此動作無法復原。', confirmText: '刪除', cancelText: '取消', danger: true }));
    if (!ok) return;
    try {
      await deleteTrip.mutateAsync(id);
      toast('旅程已刪除', 'info');
    } catch (error) {
      if (isSessionChangedError(error)) return;
      toast('刪除失敗：' + (error instanceof Error ? error.message : '未知錯誤'), 'error');
    }
  };

  const handleJump = (tripId: string) => {
    const target = tripRefs.current[tripId];
    if (target) target.scrollIntoView({ behavior: scrollBehavior(), block: 'start', inline: 'center' });
  };

  const totals = tripTotals(filteredTrips);
  const controls = <div className="home-controls">
    <h2>我的旅程</h2>
    <select aria-label="跳轉旅程" defaultValue="" onChange={event => { handleJump(event.target.value); event.target.value = ''; }} className="home-jump">
      <option value="">🔍 跳轉旅程...</option>
      {filteredTrips.map(trip => <option key={trip.id} value={trip.id}>{trip.start_date} - {trip.name}</option>)}
    </select>
    {availableGroups.length > 0 && <div className="home-chips" aria-label="群組篩選">
      <button onClick={() => setActiveGroupFilter(null)} aria-pressed={!activeGroupFilter}>全部</button>
      {availableGroups.map(group => <button key={group.id} onClick={() => setActiveGroupFilter(activeGroupFilter === group.id ? null : group.id)}
        aria-pressed={activeGroupFilter === group.id} style={activeGroupFilter === group.id ? { background: group.color, color: 'white' } : { color: `color-mix(in srgb, ${group.color} 65%, var(--color-ink))` }}>
        {group.icon} {group.name}
      </button>)}
    </div>}
  </div>;
  const emptyState = <div className="empty-state">
    <div className="empty-state-icon">🌍</div>
    <h3 className="text-lg font-bold mb-2 text-[var(--color-ink-muted)]">{!myId && !isAdmin ? '請先驗證身分' : activeGroupFilter ? '此群組還沒有旅程' : '還沒有旅程紀錄'}</h3>
    <p className="text-sm mb-6 text-[var(--color-ink-muted)]">{!myId && !isAdmin ? '請使用管理員預先指定的信箱登入後查看旅程' : '點擊右下角的 + 按鈕開始你的冒險！'}</p>
  </div>;
  const layoutProps = {
    trips: filteredTrips, groups, featured, today, totals, controls, emptyState, canCreateTrip,
    greeting: mounted ? timeGreeting(new Date().getHours()) : '',
    photos: visibleTripIds.length === 0 ? 0 : photoCount.isPending || photoCount.isError ? '—' as const : photoCount.data,
    points: (footprints.data ?? []).map((point, index) => ({
      id: `${point.trip_id}-${index}`, name: filteredTrips.find(trip => trip.id === point.trip_id)?.name ?? '旅程足跡', lat: point.lat, lng: point.lng,
    })),
    registerTrip: (id: string, node: HTMLDivElement | null) => { tripRefs.current[id] = node; },
    onEdit: openEditModal, onDelete: handleDeleteTrip,
    onCreate: openCreateModal,
  };

  return (
    <div className="min-h-screen relative font-sans" style={{ background: 'transparent', color: 'var(--color-ink)' }}>
      <Sidebar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} currentPage="itinerary" />

      <div className="home-topbar"><button onClick={() => setSidebarOpen(true)} aria-label="開啟側欄" className="home-menu">☰</button></div>
      {(tripsError || groupsError || groupMembersError) && <QueryError error={tripsError || groupsError || groupMembersError} message="旅程或群組資料載入失敗，請重新整理後再試。" />}
      {!isAdmin && !groupsError && !groupMembersError && !groupsLoading && !groupMembersLoading && availableGroups.length === 0 && <p role="status" className="p-4">你尚未加入群組，無法建立旅程。請聯絡管理員。</p>}
      <p className="px-4 text-xs">未設群組的歷史旅程僅管理員可見。</p>
      {travelEnabled && mounted && filteredTrips.filter(trip=>!trip.shared_preview).map(trip=><TodayCard key={trip.id} trip={trip} items={[]} home/>)}
      {!mounted || loading ? <main className="home-layout" aria-label="載入旅程" aria-busy="true"><div className="grid gap-8 lg:grid-cols-3"><TripCardSkeleton /><TripCardSkeleton /><TripCardSkeleton /></div></main>
        : (tripsError || groupsError || groupMembersError) ? null
        : theme === 'postcard' ? <HomePostcard {...layoutProps} />
        : theme === 'aurora' ? <HomeAurora {...layoutProps} />
        : <HomeSky {...layoutProps} />}

      <button onClick={openCreateModal} disabled={!canCreateTrip} aria-label="建立旅程" className="fab-button bg-[var(--color-primary)] text-on-primary hover:shadow-[0_8px_40px_var(--color-shadow)]">+</button>
      <button onClick={() => window.scrollTo({ top: 0, behavior: scrollBehavior() })} aria-label="回到頂端" className={`back-to-top ${showBackToTop ? 'visible' : ''}`}>↑</button>

      {/* 新增/編輯 Modal */}
      <Modal isOpen={isModalOpen} onClose={closeModal} title={editingId ? 'EDIT ARCHIVE' : 'NEW JOURNEY'}>
        <form onSubmit={handleSaveTrip}>
          <div className="space-y-6">
            <div>
              <label className="text-[11px] font-bold text-[var(--color-ink-muted)] tracking-normal ml-1 mb-2 block">旅程名稱</label>
              <input value={name} onChange={e => setName(e.target.value)} className="w-full bg-[var(--color-bg-page)] border-none p-4 rounded-xl outline-none font-bold focus:ring-2 focus:ring-[var(--color-primary)] transition-all" placeholder="2026 畢業環島" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] font-bold text-[var(--color-ink-muted)] tracking-normal ml-1 mb-2 block">開始日期</label>
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-full bg-[var(--color-bg-page)] border-none p-4 rounded-xl outline-none text-xs font-bold" />
              </div>
              <div>
                <label className="text-[11px] font-bold text-[var(--color-ink-muted)] tracking-normal ml-1 mb-2 block">結束日期</label>
                <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="w-full bg-[var(--color-bg-page)] border-none p-4 rounded-xl outline-none text-xs font-bold" />
              </div>
            </div>

            {/* 群組選擇 */}
            {(isAdmin || availableGroups.length > 0) && (
              <div>
                <label className="text-[11px] font-bold text-[var(--color-ink-muted)] tracking-normal ml-1 mb-2 block">所屬群組{isAdmin ? '（可選）' : '（必填）'}</label>
                <div className="flex flex-wrap gap-2">
                  {isAdmin && <button type="button" onClick={() => setSelectedGroupId(null)}
                    className={`px-3 py-2 rounded-xl text-xs font-bold transition-all ${!selectedGroupId ? 'bg-[var(--color-primary)] text-on-primary shadow-md' : 'bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)]'}`}
                  >不設群組</button>}
                  {availableGroups.map(g => (
                    <button key={g.id} type="button" onClick={() => setSelectedGroupId(g.id)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1 ${
                        selectedGroupId === g.id ? 'text-white shadow-md' : 'bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)]'
                      }`}
                      style={selectedGroupId === g.id ? { backgroundColor: g.color } : {}}
                    >{g.icon} {g.name}</button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="text-[11px] font-bold text-[var(--color-ink-muted)] tracking-normal ml-1 mb-2 block">封面圖片</label>
              <div className="relative">
                <input type="file" accept="image/*" onChange={handleFileUpload} className="hidden" id="file-upload" />
                <label htmlFor="file-upload" className="w-full bg-[var(--color-bg-page)] border-2 border-dashed border-[var(--color-border-strong)] p-6 rounded-xl flex flex-col items-center justify-center cursor-pointer hover:bg-[var(--color-primary-soft)] hover:border-[var(--color-primary)] transition-all">
                  {isUploading ? <span className="text-xs animate-pulse font-bold text-[var(--color-primary-strong)]">UPLOADING...</span> :
                  coverFile ? <p className="text-xs">已選擇：{coverFile.name}（儲存旅程時上傳）</p> :
                  coverUrl ? <img src={coverUrl} alt="旅程封面預覽" className="h-24 w-full object-cover rounded-2xl" /> :
                  <div className="text-center"><span className="text-2xl block mb-2">📷</span><span className="text-xs text-[var(--color-ink-muted)] font-bold">點擊上傳封面照片</span></div>}
                </label>
              </div>
            </div>
          </div>
          <div className="flex gap-4 mt-10">
            <button type="button" onClick={closeModal} className="flex-1 py-4 bg-[var(--color-surface-muted)] text-[var(--color-ink)] rounded-xl font-bold text-xs hover:bg-[var(--color-surface-hover)] transition-colors">CANCEL</button>
            <button type="submit" disabled={isUploading || !canCreateTrip} className="flex-1 py-4 bg-[var(--color-primary)] text-on-primary rounded-xl font-bold text-xs shadow-lg active:scale-95 transition-all hover:bg-[var(--color-primary-strong)]">{editingId ? 'SAVE CHANGES' : 'CREATE ARCHIVE'}</button>
          </div>
        </form>
      </Modal>

      <BottomTabs />
    </div>
  );
}