'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  title?: string;
}

export default function Modal(props: ModalProps) {
  return props.isOpen ? <OpenModal {...props} /> : null;
}

function OpenModal({ onClose, children, title }: ModalProps) {
  const [isAnimating, setIsAnimating] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setIsAnimating(true));
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previous;
    };
  }, []);

  const handleBackdropClick = () => {
    setIsAnimating(false);
    setTimeout(onClose, 300);
  };

  // Body-level: a panel with its own z-index would otherwise trap the dialog under page headers.
  return createPortal(
    <div
      className={`modal-overlay ${isAnimating ? 'modal-overlay-visible' : ''}`}
      onClick={handleBackdropClick}
    >
      <div
        className={`modal-content ${isAnimating ? 'modal-content-visible' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        {title && (
          <h2 className="text-xl font-black mb-6 tracking-tight" style={{ color: 'var(--color-ink)' }}>{title}</h2>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}
