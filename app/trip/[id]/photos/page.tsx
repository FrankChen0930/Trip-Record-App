'use client';
import { DESTINATIONS } from '@/lib/featureFlags';
import { useDestinations } from '@/features/destinations/hooks';
import {useRecordState} from '@/features/records/hooks';

import { confirmInSession } from '@/features/auth/sessionBoundary';

import { useState, useMemo, useRef } from 'react';
import { useParams } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import BottomTabs from '@/components/BottomTabs';
import Lightbox from '@/components/Lightbox';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmDialog';
import { useTrip } from '@/features/trips/hooks/useTrip';
import { usePhotos } from '@/features/photos/hooks/usePhotos';
import { useUploadPhotos, useAddPhotoLink, useDeletePhoto } from '@/features/photos/hooks/usePhotoMutations';
import { isVideoPath } from '@/features/photos/api';
import { useMediaUrls } from '@/features/photos/hooks/useMediaUrls';
import StableMasonry from '@/features/photos/components/StableMasonry';
import { tripEnded, selectedDay, orderAlbum } from '@/features/photos/lib/album';
import { useLocalToday, usePhotoPreference } from '@/features/photos/hooks/usePhotoSelection';
import type { Photo } from '@/lib/types';
import { ImagePlus } from 'lucide-react';

export default function PhotoArchivePage() {
  const { id } = useParams();
  const tripId = typeof id === 'string' ? id : undefined;
  const destinations = useDestinations(tripId);
  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const [savedSelection, saveSelection] = usePhotoPreference(`trip_${tripId}_photoDay`);
  const [dayZeroPreference] = usePhotoPreference(`trip_${tripId}_dayZero`);
  const today = useLocalToday();
  const [inputUrl, setInputUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const { confirm } = useConfirm();

  const { data: tripInfo } = useTrip(tripId);
  const { data: photos = [] } = usePhotos(tripId);
  const {photoLocked,state}=useRecordState(tripId);
  const upload = useUploadPhotos(tripId);
  const addLink = useAddPhotoLink(tripId);
  const deletePhoto = useDeletePhoto(tripId);

  // Lightbox 狀態
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  // Day 0 顯示：沿用 trip 頁的 localStorage 設定；若已有 Day 0 的照片也強制顯示
  const hasDayZeroPhotos = useMemo(() => photos.some((p) => p.day === 0), [photos]);
  const effectiveDayZero = DESTINATIONS ? (destinations.query.data?.day_zero ?? false) : dayZeroPreference === 'true' || hasDayZeroPhotos;
  const ended = tripEnded(tripInfo?.end_date, today);

  const days = useMemo(() => {
    const first = effectiveDayZero ? 0 : 1;
    const start = tripInfo?.start_date ? new Date(`${tripInfo.start_date}T12:00:00`) : null;
    const end = tripInfo?.end_date ? new Date(`${tripInfo.end_date}T12:00:00`) : null;
    const count = start && end ? Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1) : 1;
    // 保留既有 Day 0 日期定義，另納入已存在但超出行程範圍的照片日期。
    return [...new Set([...Array.from({ length: count }, (_, i) => first + i), ...photos.map(photo => photo.day)])].sort((a, b) => a - b);
  }, [tripInfo, effectiveDayZero, photos]);
  const selection = selectedDay(savedSelection, days, ended);
  const album = selection === 'all';
  const activeDay = typeof selection === 'number' ? selection : days[0];
  const setActiveDay = (day: number | 'all') => { saveSelection(String(day)); setLightboxOpen(false); };

  const getDayDate = (dayNum: number) => {
    if (!tripInfo?.start_date) return '';
    const date = new Date(`${tripInfo.start_date}T12:00:00`);
    date.setDate(date.getDate() + dayNum - (effectiveDayZero ? 0 : 1));
    return `${date.getMonth() + 1}/${date.getDate()}`;
  };

  const filteredPhotos = useMemo(() => album ? orderAlbum(photos) : photos.filter((p) => p.day === activeDay), [photos, activeDay, album]);
  const thumbnails = useMediaUrls(tripId, filteredPhotos, 'thumb');
  const originals = useMediaUrls(tripId, filteredPhotos, 'original');
  const lightboxImages = useMemo(
    () =>
      filteredPhotos.map((p) => ({
        url: originals.urls[p.id]?.url ?? '',
        version: originals.urls[p.id]?.expiresAt,
        failed: originals.error,
        refresh: () => originals.refresh(p.id),
        isVideo: isVideoPath(p.storage_path ?? p.url),
        caption: new Date(p.created_at).toLocaleDateString(),
      })),
    [filteredPhotos, originals]
  );

  const busy = photoLocked || upload.isPending || addLink.isPending;

  const handleAddLink = () => {
    if (album || !inputUrl) return;
    addLink.mutate(
      { url: inputUrl.trim(), day: activeDay },
      {
        onSuccess: () => { setInputUrl(''); toast('連結已存檔', 'success'); },
        onError: (e) => toast(`連結存檔失敗：${e.message}`, 'error'),
      }
    );
  };

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (album) return;
    const files = Array.from(e.target.files ?? []);
    e.target.value = ''; // 允許重選同一批檔案
    if (files.length === 0) return;
    upload.mutate(
      { files, day: activeDay },
      {
        onSuccess: ({ uploaded, failed }) => {
          if (uploaded > 0) toast(`已上傳 ${uploaded} 個檔案`, 'success');
          if (failed.length > 0) toast(`${failed.length} 個檔案上傳失敗`, 'error');
        },
        onError: (e) => toast(`上傳失敗：${e.message}`, 'error'),
      }
    );
  };

  const handleDelete = async (photo: Photo) => {
    const ok = await confirmInSession(() => confirm({ message: '確定要永久刪除這張影像紀錄嗎？', confirmText: '刪除', danger: true }));
    if (!ok) return;
    deletePhoto.mutate(photo, {
      onSuccess: () => toast('照片已刪除', 'info'),
      onError: (e) => toast(`刪除失敗：${e.message}`, 'error'),
    });
  };

  const statusText = album ? `全部回憶 · ${filteredPhotos.length} 個紀錄` : upload.progress
    ? `⏳ 上傳中 ${upload.progress.done}/${upload.progress.total}...`
    : busy
      ? '⏳ 處理中...'
      : `Day ${activeDay} · ${filteredPhotos.length} 個紀錄`;

  return (
    <div className="min-h-screen font-sans overflow-x-hidden" style={{ background: 'transparent', color: 'var(--color-ink)' }}>
      <Sidebar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} currentPage="photos" />

      {/* 頂部選單 */}
      <div className="fixed top-6 left-6 z-[100]">
        <button onClick={() => setSidebarOpen(true)} className="p-3 rounded-2xl glass-dark text-white shadow-2xl hover:bg-black/60 transition-all">☰</button>
      </div>

      <div className="pt-24 px-6 max-w-6xl mx-auto">
        <h1 className="text-4xl font-black tracking-tighter mb-2">PHOTO ARCHIVE</h1>
        <p className="text-xs font-bold tracking-normal mb-2" style={{ color: 'var(--color-ink-muted)' }}>
          {tripInfo?.name || '載入中...'}
        </p>
        <p className="text-[11px] font-bold tracking-normal mb-8" style={{ color: 'var(--color-ink-muted)' }}>
          {statusText}
        </p>

        {/* 3D 日期選取器 — 動態天數 */}
        <div className="sticky top-0 z-[50] py-6 backdrop-blur-md mb-6" style={{ background: 'color-mix(in srgb, var(--color-bg-page) 80%, transparent)' }}>
          <div className="flex justify-center items-center perspective-[1200px] h-20">
            <div className="flex gap-3 items-center px-10 overflow-x-auto scrollbar-hide">
              {ended && <button type="button" aria-pressed={album} onClick={() => setActiveDay('all')} className={`flex-none w-24 h-16 rounded-xl border-2 text-xs font-bold ${album ? 'bg-[var(--color-primary)] text-on-primary border-[var(--color-accent2)]' : 'bg-surface text-[var(--color-ink-muted)] border-[var(--color-border-hairline)]'}`}>全部回憶</button>}
              {days.map((d) => {
                const diff = album ? 0 : d - activeDay;
                const visualAbsDiff = Math.min(Math.abs(diff), 3);
                return (
                  <button
                    aria-pressed={!album && activeDay === d}
                    key={d} onClick={() => setActiveDay(d)}
                    style={{
                      transform: `rotateY(${visualAbsDiff * (diff > 0 ? 18 : -18)}deg) scale(${1 - visualAbsDiff * 0.1}) translateZ(${-visualAbsDiff * 30}px)`,
                      opacity: 1 - visualAbsDiff * 0.2,
                    }}
                    className={`transition-[transform,opacity] duration-500 motion-reduce:transition-none motion-reduce:!transform-none flex-none w-20 h-16 rounded-xl font-bold shadow-lg border-2 flex flex-col items-center justify-center ${
                      !album && activeDay === d
                        ? 'bg-[var(--color-primary)] text-on-primary border-[var(--color-accent2)] scale-110 z-20'
                        : 'bg-surface text-[var(--color-ink-muted)] border-[var(--color-border-hairline)] hover:border-[var(--color-border-brand)]'
                    }`}
                  >
                    <span className="text-xs">D{d}</span>
                    <span className={`text-[11px] ${!album && activeDay === d ? 'text-on-primary' : 'text-[var(--color-ink-muted)]'}`}>{getDayDate(d)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 照片網格 */}
        {filteredPhotos.length === 0 ? (
          <div className="empty-state pb-48">
            <div className="empty-state-icon">📸</div>
            <h3 className="text-lg font-bold mb-2" style={{ color: 'var(--color-ink-muted)' }}>{album ? '這趟旅程還沒有照片' : '這天還沒有照片'}</h3>
            {!album && <p className="text-sm" style={{ color: 'var(--color-ink-muted)' }}>使用底部控制列上傳或貼上連結！</p>}
          </div>
        ) : (
          <StableMasonry thumbnails={thumbnails} originals={originals} photos={filteredPhotos} album={album} onOpen={index => { setLightboxIndex(index); setLightboxOpen(true); }} onDelete={photoLocked||state==='completed'?undefined:handleDelete} />
        )}
      </div>

      {/* 混合式存檔控制中心 */}
      {process.env.NEXT_PUBLIC_LOCAL_AUTH==='1'&&<p role="status" className="p-4">LOCAL ONLY · 合成照片私人儲存路徑；R2 真實簽名尚未驗證。</p>}
      {photoLocked&&<p role="status" className="p-4">旅程唯讀或狀態尚未確認。</p>}
      {!photoLocked && !album && <div className="photo-upload-bar fixed bottom-8 left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-3rem)] max-w-lg">
        <div className="glass-dark rounded-[2rem] p-4 shadow-[0_20px_60px_rgba(0,0,0,0.5)] flex flex-col gap-3">
          <div className="flex gap-2">
            <input
              value={inputUrl}
              onChange={(e) => setInputUrl(e.target.value)}
              placeholder="貼上外部相簿連結..."
              className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-xs text-white outline-none focus:border-[var(--color-accent2)] transition-all placeholder:text-[var(--color-ink-muted)]"
            />
            <button
              onClick={handleAddLink}
              disabled={!inputUrl || busy}
              className="bg-[var(--color-primary)] text-on-primary px-5 py-3 rounded-xl text-xs font-bold uppercase tracking-widest active:scale-95 transition-all disabled:opacity-30 hover:bg-[var(--color-primary-strong)]"
            >
              Add
            </button>
          </div>
          <div className="h-[1px] bg-white/5 mx-4" />
          <div className="flex items-center justify-between px-4">
            <span className="text-[11px] font-bold text-white tracking-normal">
              {upload.progress ? `上傳中 ${upload.progress.done}/${upload.progress.total}` : '上傳照片 / 影片（可多選）'}
            </span>
            <button
              aria-label="上傳照片"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
              className={`bg-[var(--color-primary)] text-on-primary p-2.5 rounded-xl hover:bg-[var(--color-primary-strong)] transition-all ${busy ? 'opacity-40 pointer-events-none animate-pulse motion-reduce:animate-none' : ''}`}
            >
              <ImagePlus className="w-4 h-4" />
            </button>
            <input ref={fileInputRef} type="file" accept="image/*,video/mp4,video/quicktime" multiple onChange={handleUpload} className="hidden" />
          </div>
        </div>
      </div>}

      {/* Lightbox */}
      <Lightbox
        key={`${tripId}:${selection}:${lightboxOpen}`}
        images={lightboxImages}
        currentIndex={lightboxIndex}
        isOpen={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
      />

      <BottomTabs />
    </div>
  );
}
