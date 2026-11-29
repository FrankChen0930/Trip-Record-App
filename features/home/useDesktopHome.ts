'use client';

import { useSyncExternalStore } from 'react';

const query = '(min-width: 1024px)';
const subscribe = (notify: () => void) => {
  const media = matchMedia(query);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
};

// 與 lg 斷點同步，手機不掛載 Leaflet 或讀取桌面足跡。
export function useDesktopHome() {
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches, () => false);
}
