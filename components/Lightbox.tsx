'use client';

import { useEffect, useState, useCallback } from 'react';

function Media({ image }: { image: { url: string; version?: number; caption?: string; isVideo?: boolean; failed?: boolean; refresh?: () => Promise<boolean> } }) {
  const [failed, setFailed] = useState(false);
  const recover = async () => { if (!await image.refresh?.()) setFailed(true); };
  if (failed || image.failed) return <p role="alert">無法載入媒體</p>;
  if (!image.url) return <p role="status">載入媒體中…</p>;
  return image.isVideo
    ? <video key={image.version} src={image.url} controls autoPlay playsInline onError={() => void recover()} className="lightbox-image" />
    // eslint-disable-next-line @next/next/no-img-element
    : <img key={image.version} src={image.url} alt={image.caption || 'Photo'} onError={() => void recover()} className="lightbox-image" />;
}

interface LightboxProps {
  images: { url: string; version?: number; caption?: string; isVideo?: boolean; failed?: boolean; refresh?: () => Promise<boolean> }[];
  currentIndex: number;
  isOpen: boolean;
  onClose: () => void;
}

export default function Lightbox({ images, currentIndex, isOpen, onClose }: LightboxProps) {
  const [index, setIndex] = useState(currentIndex);
  const [isAnimating, setIsAnimating] = useState(false);

  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => setIsAnimating(true));
      document.body.style.overflow = 'hidden';
    }
    return () => { document.body.style.overflow = ''; };
  }, [isOpen]);

  const goNext = useCallback(() => {
    setIndex(prev => (prev + 1) % images.length);
  }, [images.length]);

  const goPrev = useCallback(() => {
    setIndex(prev => (prev - 1 + images.length) % images.length);
  }, [images.length]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose, goNext, goPrev]);

  if (!isOpen || images.length === 0) return null;

  return (
    <div className={`lightbox-overlay ${isAnimating ? 'lightbox-visible' : ''}`} onClick={onClose}>
      <button className="lightbox-close" onClick={onClose}>✕</button>

      <button className="lightbox-nav lightbox-prev" onClick={(e) => { e.stopPropagation(); goPrev(); }}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6" /></svg>
      </button>

      <div className="lightbox-image-wrapper" onClick={(e) => e.stopPropagation()}>
        {images[index] && <Media key={index} image={images[index]} />}
        <div className="lightbox-caption">
          <span>{index + 1} / {images.length}</span>
          {images[index]?.caption && <span className="ml-4 opacity-70">{images[index].caption}</span>}
        </div>
      </div>

      <button className="lightbox-nav lightbox-next" onClick={(e) => { e.stopPropagation(); goNext(); }}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="9 18 15 12 9 6" /></svg>
      </button>
    </div>
  );
}
