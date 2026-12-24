'use client';

import { useEffect, useState, useCallback } from 'react';

interface LightboxProps {
  images: { url: string; caption?: string; isVideo?: boolean }[];
  currentIndex: number;
  isOpen: boolean;
  onClose: () => void;
}

export default function Lightbox(props: LightboxProps) {
  return props.isOpen && props.images.length > 0 ? <OpenLightbox key={props.currentIndex} {...props} /> : null;
}

function OpenLightbox({ images, currentIndex, onClose }: LightboxProps) {
  const [index, setIndex] = useState(currentIndex);
  const [isAnimating, setIsAnimating] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setIsAnimating(true));
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { cancelAnimationFrame(frame); document.body.style.overflow = previous; };
  }, []);

  const goNext = useCallback(() => {
    setIndex(prev => (prev + 1) % images.length);
  }, [images.length]);

  const goPrev = useCallback(() => {
    setIndex(prev => (prev - 1 + images.length) % images.length);
  }, [images.length]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, goNext, goPrev]);


  return (
    <div className={`lightbox-overlay ${isAnimating ? 'lightbox-visible' : ''}`} onClick={onClose}>
      <button className="lightbox-close" onClick={onClose}>✕</button>

      <button className="lightbox-nav lightbox-prev" onClick={(e) => { e.stopPropagation(); goPrev(); }}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6" /></svg>
      </button>

      <div className="lightbox-image-wrapper" onClick={(e) => e.stopPropagation()}>
        {images[index]?.isVideo ? (
          <video
            key={images[index]?.url}
            src={images[index]?.url}
            controls
            autoPlay
            playsInline
            className="lightbox-image"
          />
        ) : (
          <img
            src={images[index]?.url}
            alt={images[index]?.caption || 'Photo'}
            className="lightbox-image"
          />
        )}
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
