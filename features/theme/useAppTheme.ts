'use client';

import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { parseTheme, THEME_STORAGE_KEY, type AppTheme } from './theme';

const CHANGE_EVENT = 'app-theme-change';
const getServerSnapshot = () => 'sky' as const;
const getSnapshot = () => parseTheme(document.documentElement.dataset.appTheme);

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    try {
      if (event.storageArea && event.storageArea !== window.localStorage) return;
    } catch { return; }
    document.documentElement.dataset.appTheme = parseTheme(event.newValue);
    onChange();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

let activeTransition: ViewTransition | undefined;

function setTheme(theme: AppTheme, origin?: { x: number; y: number }) {
  const next = parseTheme(theme);
  if (getSnapshot() === next) return;
  const root = document.documentElement;
  const apply = () => {
    root.dataset.appTheme = next;
    try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch { /* 儲存受限時仍可在本頁切換。 */ }
    flushSync(() => window.dispatchEvent(new Event(CHANGE_EVENT)));
  };
  activeTransition?.skipTransition();
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    apply();
    return;
  }
  const x = origin?.x ?? innerWidth / 2;
  const y = origin?.y ?? innerHeight / 2;
  root.style.setProperty('--theme-reveal-x', `${x}px`);
  root.style.setProperty('--theme-reveal-y', `${y}px`);
  root.style.setProperty('--theme-reveal-radius', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
  activeTransition = document.startViewTransition(apply);
  // 背景分頁或瀏覽器略過動畫時，ready 可能被拒絕。
  void activeTransition.ready.catch(() => {});
}

export function useAppTheme() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return { theme, setTheme };
}
