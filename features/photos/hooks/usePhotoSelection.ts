'use client';
import { experienceNow } from '@/lib/uiux-clock';
import { useCallback, useSyncExternalStore } from 'react';
import { onSessionReset } from '@/features/auth/sessionBoundary';
import { localDate } from '../lib/album';

const preferenceEvent = 'photo-selection-change';
function subscribe(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(preferenceEvent, callback);
  return () => { window.removeEventListener('storage', callback); window.removeEventListener(preferenceEvent, callback); };
}
const memory = new Map<string, string>();
onSessionReset(() => memory.clear());
export function usePhotoPreference(key: string) {
  const snapshot = useCallback(() => {
    try { return memory.get(key) ?? localStorage.getItem(key); } catch { return memory.get(key) ?? null; }
  }, [key]);
  const value = useSyncExternalStore(subscribe, snapshot, () => null);
  function save(value: string) {
    try { localStorage.setItem(key, value); memory.delete(key); } catch { memory.set(key, value); }
    window.dispatchEvent(new Event(preferenceEvent));
  }
  return [value, save] as const;
}
function subscribeDate(callback: () => void) {
  const timer = window.setInterval(callback, 30_000);
  window.addEventListener('focus', callback);
  return () => { window.clearInterval(timer); window.removeEventListener('focus', callback); };
}
export function useLocalToday() {
  return useSyncExternalStore(subscribeDate, () => localDate(experienceNow()), () => '');
}
