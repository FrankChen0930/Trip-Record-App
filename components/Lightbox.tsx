'use client';

import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import { PlaceArt } from '@/components/scene/PlaceArt';
import { useEffect, useState, useCallback, useRef } from 'react';

function Media({ image }: { image: { url: string; version?: number; caption?: string; isVideo?: boolean; failed?: boolean; refresh?: () => Promise<boolean> } }) {
  const [failed, setFailed] = useState(false);
  const recover = async () => { if (!await image.refresh?.()) setFailed(true); };
  if (failed || image.failed) return <div role="alert" className="ui-empty">
    <PlaceArt place="sea" />
    <p>無法載入媒體</p>
  </div>;
  if (!image.url) return <p role="status">載入媒體中…</p>;
  return image.isVideo
    ? <video
      key={image.version}
      src={image.url}
      controls
      autoPlay
      playsInline
      onError={() => void recover()}
      className="lightbox-image" />
    // eslint-disable-next-line @next/next/no-img-element
    : <img
      key={image.version}
      src={image.url}
      alt={image.caption || '旅程照片'}
      onError={() => void recover()}
      className="lightbox-image" />;
}

interface LightboxProps {
  images: { url: string; version?: number; caption?: string; isVideo?: boolean; failed?: boolean; refresh?: () => Promise<boolean> }[];
  currentIndex: number;
  isOpen: boolean;
  onClose: () => void;
}

export default function Lightbox(props: LightboxProps) {
  return props.isOpen && props.images.length > 0 ? <OpenLightbox key={props.currentIndex} {...props} /> : null;
}

function OpenLightbox({ images, currentIndex, onClose }: LightboxProps) {
  const panel = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [index, setIndex] = useState(currentIndex);
  const [isAnimating, setIsAnimating] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setIsAnimating(true));
    const previous = document.body.style.overflow;
    const opener = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previous;
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const goNext = useCallback(() => {
    setIndex(prev => (prev + 1) % images.length);
  }, [images.length]);

  const goPrev = useCallback(() => {
    setIndex(prev => (prev - 1 + images.length) % images.length);
  }, [images.length]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && panel.current) {
        const controls = [...panel.current.querySelectorAll<HTMLElement>('button,video[controls]')];
        const first = controls[0], last = controls.at(-1);
        if (e.shiftKey ? document.activeElement === first : document.activeElement === last) {
          e.preventDefault();
          (e.shiftKey ? last : first)?.focus();
        }
      }
      if (['Escape', 'ArrowRight', 'ArrowLeft'].includes(e.key)) e.preventDefault();
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, goNext, goPrev]);


  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label="相片檢視器"
      className={`lightbox-overlay ${isAnimating ? 'lightbox-visible' : ''}`}
      onClick={onClose}>
      <button
        ref={closeButton}
        type="button"
        aria-label="關閉相片"
        className="lightbox-close min-h-11 min-w-11"
        onClick={onClose}><X aria-hidden="true" /></button>

      <button
        type="button"
        aria-label="上一張"
        className="lightbox-nav lightbox-prev min-h-11 min-w-11"
        onClick={(e) => { e.stopPropagation(); goPrev(); }}>
        <ChevronLeft aria-hidden="true" />
      </button>

      <div className="lightbox-image-wrapper" onClick={(e) => e.stopPropagation()}>
        {images[index] && <Media key={index} image={images[index]} />}
        <div className="lightbox-caption" aria-live="polite">
          <span>{index + 1} / {images.length}</span>
          {images[index]?.caption && <span className="ml-4 opacity-70">{images[index].caption}</span>}
        </div>
      </div>

      <button
        type="button"
        aria-label="下一張"
        className="lightbox-nav lightbox-next min-h-11 min-w-11"
        onClick={(e) => { e.stopPropagation(); goNext(); }}>
        <ChevronRight aria-hidden="true" />
      </button>
    </div>
  );
}
