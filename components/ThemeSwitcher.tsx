'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Palette } from 'lucide-react';
import { APP_THEMES } from '@/features/theme/theme';
import { useAppTheme } from '@/features/theme/useAppTheme';

export function ThemeOptions({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme } = useAppTheme();
  return (
    <div role="group" aria-label="主題" className={compact ? 'grid grid-cols-3 gap-2' : 'grid gap-2'}>
      {APP_THEMES.map(option => (
        <button
          key={option.id}
          type="button"
          aria-pressed={theme === option.id}
          className={`theme-option ${compact ? 'flex-col text-[11px] p-1.5' : 'text-sm p-2.5'}`}
          onClick={event => {
            const rect = event.currentTarget.getBoundingClientRect();
            setTheme(option.id, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
          }}
        >
          <span aria-hidden="true" className={`theme-swatch theme-swatch-${option.id}`}><i /></span>
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  );
}

function DesktopSwitcher() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <div ref={ref} className="theme-switcher hidden lg:block" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
    }}>
      <button ref={trigger} type="button" aria-label="切換主題" aria-expanded={open} aria-controls={id}
        className="theme-trigger" onClick={() => setOpen(value => !value)}>
        <Palette aria-hidden="true" className="h-5 w-5" />
      </button>
      {open && <div id={id} className="theme-popover" role="region" aria-label="選擇主題">
        <p className="mb-2 text-xs font-bold text-ink-muted">主題</p>
        <ThemeOptions />
      </div>}
    </div>
  );
}

export function ThemeSwitcher() {
  const pathname = usePathname();
  if (/^\/trip\/[^/]+\/plan\/?$/.test(pathname ?? '')) return null;
  return <DesktopSwitcher key={pathname} />;
}
