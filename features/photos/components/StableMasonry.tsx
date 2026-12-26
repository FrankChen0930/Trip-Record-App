'use client';

/* 縮圖需原生 lazy、自然比例與一次原圖備援，保留原生 img。 */

import { onSessionReset } from '@/features/auth/sessionBoundary';
import { useState, useSyncExternalStore } from 'react';
import { PlaceArt } from '@/components/scene/PlaceArt';
import { Folder, Play, Trash2 } from 'lucide-react';
import type { Photo } from '@/lib/types';
import { isVideoPath } from '../api';
import type { useMediaUrls } from '../hooks/useMediaUrls';
import { aspectRatio, assignColumns } from '../lib/masonry';

const ratios = new Map<string, number>();
onSessionReset(() => ratios.clear());
const mediaKey = (photo: Photo) => `${photo.id}:${photo.storage_path ?? photo.url}`;
function subscribe(callback: () => void) {
  const queries = [window.matchMedia('(min-width: 768px)'), window.matchMedia('(min-width: 1024px)')];
  queries.forEach(query => query.addEventListener('change', callback));
  return () => queries.forEach(query => query.removeEventListener('change', callback));
}
function columnCount() {
  return window.matchMedia('(min-width: 1024px)').matches ? 4 : window.matchMedia('(min-width: 768px)').matches ? 3 : 2;
}

type Media = ReturnType<typeof useMediaUrls>;
type Props = { thumbnails: Media; originals: Media; photos: Photo[]; album: boolean; onOpen: (index: number) => void; onDelete?: (photo: Photo) => void };

export default function StableMasonry(props: Props) {
  const count = useSyncExternalStore(subscribe, columnCount, () => 2);
  // 僅清單身分或欄數改變才重新配置；圖片載入只更新各自保留的高度。
  const identity = JSON.stringify([count, props.photos.map(mediaKey)]);
  return <Columns
    key={identity}
    {...props}
    count={count} />;
}

function Columns({ photos, album, count, onOpen, onDelete, thumbnails, originals }: Props & { count: number }) {
  const [assignments] = useState(() => assignColumns(photos.map(photo => ratios.get(mediaKey(photo))), count));
  const columns = Array.from({ length: count }, () => [] as { photo: Photo; index: number }[]);
  photos.forEach((photo, index) => columns[assignments[index]].push({ photo, index }));
  return (
    <div className="grid gap-3 pb-6" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
      {columns.map((column, index) => (
        <div key={index} className="flex min-w-0 flex-col gap-3">
          {column.map(({ photo, index }) => <Tile
            thumbnails={thumbnails}
            originals={originals}
            key={mediaKey(photo)}
            photo={photo}
            album={album}
            onOpen={() => onOpen(index)}
            onDelete={onDelete ? () => onDelete(photo) : undefined} />)}
        </div>
      ))}
    </div>
  );
}

function Tile({ photo, album, onOpen, onDelete, thumbnails, originals }: { thumbnails: Media; originals: Media; photo: Photo; album: boolean; onOpen: () => void; onDelete?: () => void }) {
  const [ratio, setRatio] = useState(() => ratios.get(mediaKey(photo)) ?? 4 / 3);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [fallback, setFallback] = useState(false);
  const src = originals.urls[photo.id]?.url;
  const thumb = thumbnails.urls[photo.id]?.url;
  const media = fallback ? src : thumb;
  const version = (fallback ? originals : thumbnails).urls[photo.id]?.expiresAt;
  async function recover() {
    if (await (fallback ? originals : thumbnails).refresh(photo.id)) return;
    if (!fallback && !video && src) { setFallback(true); return; }
    setFailed(true); setLoaded(true);
  }
  const video = isVideoPath(photo.storage_path ?? photo.url);
  const external = !video && !photo.is_storage && !photo.url.includes('/storage/v1/object/') && (photo.url.includes('drive.google.com/drive/folders') || photo.url.includes('photos.app.goo.gl') || (!photo.url.match(/\.(jpeg|jpg|gif|png|webp)/i) && !photo.url.includes('uc?export=view')));
  function remember(width: number, height: number) {
    const next = aspectRatio(width, height);
    if (ratios.size >= 2000) ratios.delete(ratios.keys().next().value!);
    ratios.set(mediaKey(photo), next);
    setRatio(next);
    setLoaded(true);
  }
  return (
    <div
      className="relative overflow-hidden rounded-xl border border-[var(--color-border-hairline)] bg-[var(--color-surface-muted)] shadow-sm"
      style={{ aspectRatio: ratio }}>
      {external ? (
        <a
          href={photo.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-full flex-col items-center justify-center gap-3 bg-surface p-4 text-center text-[var(--color-ink-muted)]">
          <Folder className="h-10 w-10 text-[var(--color-accent2)]" />
          <span className="text-xs font-bold">外部雲端相簿連結</span>
        </a>
      ) : (
        <>
          {!loaded && <div aria-hidden="true" className="skeleton-block absolute inset-0 motion-reduce:animate-none" />}
          <button
            type="button"
            onClick={onOpen}
            aria-label={`開啟${video ? '影片' : '照片'}：${new Date(photo.created_at).toLocaleDateString()}`}
            className="absolute inset-0 h-full w-full focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[var(--color-primary)]">
            {media && !failed && (video ? (
              <>
                <video
                  key={version}
                  src={media}
                  onError={() => void recover()}
                  preload={album ? 'none' : 'metadata'}
                  muted
                  playsInline
                  onLoadedMetadata={event => remember(event.currentTarget.videoWidth, event.currentTarget.videoHeight)}
                  className="h-full w-full object-cover pointer-events-none" />
                <span className="absolute inset-0 flex items-center justify-center"><span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/50 text-white"><Play className="h-5 w-5" fill="currentColor" /></span></span>
              </>
            ) : (
              <img
                key={version}
                src={media}
                alt="旅程回憶"
                loading="lazy"
                decoding="async"
                onLoad={event => remember(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)}
                onError={() => void recover()}
                className={`h-full w-full object-cover transition-opacity duration-300 motion-reduce:transition-none ${loaded ? 'opacity-100' : 'opacity-0'}`} />
            ))}
            {(failed || thumbnails.error || originals.error) && <span
              className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface p-3 text-xs text-[var(--color-ink-muted)]"><PlaceArt place="sea" className="max-h-20 max-w-20" /><span>無法載入，點擊開啟原圖</span></span>}
          </button>
        </>
      )}
      <span
        className="pointer-events-none absolute bottom-2 left-2 max-w-[calc(100%-1rem)] rounded-lg bg-black/60 px-2 py-1 text-[11px] text-white">
        {album ? `第 ${photo.day} 天 · ` : ''}{new Date(photo.created_at).toLocaleDateString()}{video ? ' · 影片' : external ? ' · 外部連結' : ''}
      </span>
      {onDelete && <button
        type="button"
        onClick={onDelete}
        aria-label="刪除影像紀錄"
        className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--color-danger-soft)] text-[var(--color-danger-ink)] shadow-sm hover:bg-[var(--color-danger-strong)] hover:text-[var(--color-on-danger)]"><Trash2 className="h-4 w-4" /></button>}
    </div>
  );
}
