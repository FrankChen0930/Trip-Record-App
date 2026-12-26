'use client';
import { DESTINATIONS } from '@/lib/featureFlags';
import { useDestinations } from '@/features/destinations/hooks';
import { useRecordState } from '@/features/records/hooks';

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
import { ImagePlus, Menu, Link as LinkIcon, Check, CircleAlert, LoaderCircle } from 'lucide-react';
import { Button, Disclosure, EmptyState, IconButton, Notice, PageHead } from '@/components/ui';
import { sceneFor } from '@/lib/scene';
import '@/features/photos/components/photos.css';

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
  const { photoLocked, state } = useRecordState(tripId);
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
    ? `上傳中 ${upload.progress.done}/${upload.progress.total}...`
    : busy
      ? '處理中...'
      : `第 ${activeDay} 天 · ${filteredPhotos.length} 個紀錄`;

  return (
    <div className="photo-page min-h-screen">
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setSidebarOpen(false)}
        currentPage="photos" />
      <main className="ui-page">
        <PageHead
          scene={sceneFor(tripInfo?.name)}
          title="旅程相簿"
          actions={
            <IconButton
              label="開啟選單"
              className="ui-glass"
              onClick={() => setSidebarOpen(true)}><Menu aria-hidden="true" /></IconButton>
          }>{tripInfo?.name || '載入中...'}</PageHead>
        <div className="photo-toolbar">
          <p role="status" className="ui-muted">{statusText}</p>
          {!photoLocked && !album && <Button
            aria-label="上傳照片"
            disabled={busy}
            icon={<ImagePlus aria-hidden="true" />}
            onClick={() => fileInputRef.current?.click()}>上傳照片</Button>}
        </div>
        <div className="ui-chips photo-days" aria-label="相簿日期">
          {ended && <button
            type="button"
            aria-pressed={album}
            onClick={() => setActiveDay('all')}
            className="ui-chip">全部回憶</button>}
          {days.map(d => <button
            key={d}
            aria-label={`D${d} ${getDayDate(d)}`}
            aria-pressed={!album && activeDay === d}
            onClick={() => setActiveDay(d)}
            className="ui-chip">
            第 {d} 天 <span>{getDayDate(d)}</span>
          </button>)}
        </div>
        {filteredPhotos.length === 0 ? (
          <EmptyState
            place="sea"
            title={album ? '這趟旅程還沒有照片' : '這天還沒有照片'}
            action={
              !photoLocked && !album ? <Button
                variant="secondary"
                onClick={() => fileInputRef.current?.click()}
                icon={<ImagePlus aria-hidden="true" />}>選擇照片</Button> : undefined
            }>把沿途的風景與笑容，留在這裡。</EmptyState>
        ) : (
          [...new Set(filteredPhotos.map(photo => photo.day))].map(day => {
            const group = filteredPhotos.filter(photo => photo.day === day);
            return <section key={day} className="photo-day-group">
              <div className="ui-section-head">
                <h2>第 {day} 天 <span className="ui-muted">{getDayDate(day)}</span></h2>
                <span className="ui-muted">{group.length} 個紀錄</span>
              </div>
              <StableMasonry
                thumbnails={thumbnails}
                originals={originals}
                photos={group}
                album={album}
                onOpen={index => {
                  setLightboxIndex(filteredPhotos.indexOf(group[index]));
                  setLightboxOpen(true);
                }}
                onDelete={photoLocked || state === 'completed' ? undefined : handleDelete} />
            </section>;
          })
        )}
        {upload.variables && <Disclosure summary={`第 ${upload.variables.day} 天・上傳紀錄（${upload.variables.files.length}）`} open>
          <ul className="photo-upload-list" aria-live="polite">
            {upload.variables.files.map((file, index) => {
              const failed = upload.isError || upload.data?.failed.includes(file.name);
              const status = upload.isPending ? index > (upload.progress?.done ?? 0) ? '等待' : '上傳中' : failed ? '失敗' : '完成';
              return <li key={`${index}:${file.name}`}>
                {status === '完成' ? <Check aria-hidden="true" /> : status === '失敗' ? <CircleAlert aria-hidden="true" /> : <LoaderCircle aria-hidden="true" />}
                <span>{file.name}</span>
                <strong>{status}</strong>
                {status === '失敗' && !photoLocked && !album && <Button
                  variant="ghost"
                  aria-label={`重試 ${file.name}`}
                  disabled={busy}
                  onClick={() => {
                    if (!upload.variables) return;
                    upload.mutate({ files: [file], day: upload.variables.day }, {
                      onSuccess: ({ uploaded, failed }) => {
                        if (uploaded > 0) toast(`已上傳 ${uploaded} 個檔案`, 'success');
                        if (failed.length > 0) toast(`${failed.length} 個檔案上傳失敗`, 'error');
                      },
                      onError: (e) => toast(`上傳失敗：${e.message}`, 'error'),
                    });
                  }}>重試</Button>}
              </li>;
            })}
          </ul>
          {upload.isPending && <p className="ui-muted">檔案處理後會一併儲存；完成狀態以整批儲存結果為準。</p>}
          {(upload.isError || !!upload.data?.failed.length) && <p>可重試失敗檔案，或使用「上傳照片」重新選檔。</p>}
        </Disclosure>}
        {process.env.NEXT_PUBLIC_LOCAL_AUTH === '1' && <Notice role="status">本機模式 · 合成照片私人儲存路徑；R2 真實簽名尚未驗證。</Notice>}
        {photoLocked && <Notice role="status">旅程唯讀或狀態尚未確認。</Notice>}
        {!photoLocked && !album && <div className="photo-upload-bar">
          <Disclosure
            summary="貼上相簿連結"
            icon={<LinkIcon aria-hidden="true" />}>
            <div className="photo-link-form">
              <input
                aria-label="外部相簿連結"
                value={inputUrl}
                onChange={event => setInputUrl(event.target.value)}
                placeholder="貼上外部相簿連結..."
                className="ui-input" />
              <Button
                variant="secondary"
                aria-label="Add 儲存連結"
                onClick={handleAddLink}
                disabled={!inputUrl || busy}>儲存連結</Button>
            </div>
          </Disclosure>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/mp4,video/quicktime"
            multiple
            onChange={handleUpload}
            className="hidden" />
        </div>}
      </main>

      <Lightbox
        key={`${tripId}:${selection}:${lightboxOpen}`}
        images={lightboxImages}
        currentIndex={lightboxIndex}
        isOpen={lightboxOpen}
        onClose={() => setLightboxOpen(false)} />
      <BottomTabs />
    </div>
  );
}
