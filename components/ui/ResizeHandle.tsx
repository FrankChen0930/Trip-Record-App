'use client';

import { useEffect, useRef, useState } from 'react';
import { stepSize } from '@/features/plan/panelSizes';

interface ResizeHandleProps {
  orientation: 'vertical' | 'horizontal';
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unitsPerPixel: number;
  /** Reverse arrow-key size changes for a panel after the divider. */
  invert?: boolean;
  onChange: (value: number) => void;
  onReset: () => void;
  className?: string;
}

export default function ResizeHandle({ orientation, label, value, min, max, step, unitsPerPixel, invert = false, onChange, onReset, className = '' }: ResizeHandleProps) {
  const vertical = orientation === 'vertical';
  const drag = useRef<{ id: number; position: number; value: number } | null>(null);
  const restore = useRef<(() => void) | null>(null);
  const [active, setActive] = useState(false);
  const finish = () => {
    drag.current = null;
    restore.current?.();
    restore.current = null;
    setActive(false);
  };
  useEffect(() => () => restore.current?.(), []);

  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation={orientation}
      aria-valuenow={Number(value.toFixed(2))}
      aria-valuemin={Number(min.toFixed(2))}
      aria-valuemax={Number(max.toFixed(2))}
      tabIndex={0}
      data-active={active}
      className={`plan-resize-handle ${vertical ? 'plan-resize-vertical' : 'plan-resize-horizontal'} ${className}`}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0 || drag.current) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, position: vertical ? event.clientX : event.clientY, value };
        const body = document.body;
        const cursor = body.style.cursor;
        const selection = body.style.userSelect;
        const previous = body.getAttribute('data-plan-resizing');
        body.style.cursor = vertical ? 'col-resize' : 'row-resize';
        body.style.userSelect = 'none';
        body.setAttribute('data-plan-resizing', 'true');
        restore.current = () => {
          body.style.cursor = cursor;
          body.style.userSelect = selection;
          if (previous === null) body.removeAttribute('data-plan-resizing');
          else body.setAttribute('data-plan-resizing', previous);
        };
        setActive(true);
      }}
      onPointerMove={event => {
        if (drag.current?.id !== event.pointerId) return;
        event.stopPropagation();
        const position = vertical ? event.clientX : event.clientY;
        onChange(drag.current.value + (position - drag.current.position) * unitsPerPixel);
      }}
      onPointerUp={event => {
        if (drag.current?.id !== event.pointerId) return;
        event.stopPropagation();
        finish();
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onMouseDown={event => event.stopPropagation()}
      onTouchStart={event => event.stopPropagation()}
      onDoubleClick={event => { event.stopPropagation(); onReset(); }}
      onKeyDown={event => {
        const arrows = vertical ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
        if (![...arrows, 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const next = stepSize(value, event.key, min, max, step, invert);
        if (next !== null) onChange(next);
      }}
    >
      <span className="plan-resize-grip" aria-hidden="true"><i /><i /><i /></span>
    </div>
  );
}
