'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  title?: string;
  size?: 'normal' | 'wide';
}

export default function Modal(props: ModalProps) {
  return props.isOpen ? <OpenModal {...props} /> : null;
}

const focusable = 'a[href],button:not(:disabled),input:not(:disabled):not([type=hidden]),select:not(:disabled),textarea:not(:disabled),summary,[tabindex]:not([tabindex="-1"])';
const open: symbol[] = [];

function OpenModal({ onClose, children, title, size = 'normal' }: ModalProps) {
  const [visible, setVisible] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latestClose = useRef(onClose);
  const id = useId();
  useEffect(() => { latestClose.current = onClose; }, [onClose]);
  const close = useCallback(() => {
    if (closing.current) return;
    setVisible(false);
    closing.current = setTimeout(() => latestClose.current(), 160);
  }, []);

  useEffect(() => {
    const token = Symbol('modal'), opener = document.activeElement as HTMLElement | null;
    open.push(token);
    const frame = requestAnimationFrame(() => setVisible(true));
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      // Only the top dialog reacts, and a confirmation above it goes first.
      if (open.at(-1) !== token || document.querySelector('.confirm-overlay') || event.defaultPrevented) return;
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab' || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(focusable)].filter(item => item.offsetParent !== null);
      const first = items[0], last = items.at(-1), active = document.activeElement;
      if (!first || !last) { event.preventDefault(); return; }
      if (!panel.current.contains(active) || (event.shiftKey ? active === first || active === panel.current : active === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(closing.current);
      closing.current = undefined;
      document.removeEventListener('keydown', onKey);
      open.splice(open.indexOf(token), 1);
      document.body.style.overflow = previous;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [close]);

  // Body-level: a panel with its own z-index would otherwise trap the dialog under page headers.
  return createPortal(
    <div className={`modal-overlay ${visible ? 'modal-overlay-visible' : ''}`} onClick={close}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={title ? id : undefined} tabIndex={-1} data-size={size}
        className={`modal-content outline-none ${visible ? 'modal-content-visible' : ''}`} onClick={event => event.stopPropagation()}>
        <div className="modal-head">
          {title ? <h2 id={id}>{title}</h2> : <span className="flex-1" />}
          <button type="button" aria-label="關閉視窗" className="ui-icon-btn" onClick={close}><X aria-hidden="true" /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
