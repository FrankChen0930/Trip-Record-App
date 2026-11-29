import type { GoogleLoadState } from './mapHelpers';

let cached: Promise<void> | undefined;
let state: GoogleLoadState = 'idle';
const subscribers = new Set<() => void>();
let rejectLoad: ((error: Error) => void) | undefined;

function publish(next: GoogleLoadState) {
  state = next;
  subscribers.forEach((notify) => notify());
}

export const getGoogleLoadState = () => state;
export const getGoogleServerState = (): GoogleLoadState => 'idle';
export function subscribeGoogleLoad(notify: () => void) {
  subscribers.add(notify);
  return () => { subscribers.delete(notify); };
}

export function reportGoogleFailure() {
  publish('error');
  rejectLoad?.(new Error('Google 地圖載入或驗證失敗'));
}

// 依官方動態程式庫匯入 bootstrap 改寫為 TypeScript；全頁只插入一次 script。
// https://developers.google.com/maps/documentation/javascript/load-maps-js-api
function bootstrap(key: string) {
  const host = window as unknown as { google?: { maps?: Partial<typeof google.maps> & { __ib__?: () => void } } };
  const namespace = host.google ??= {};
  const maps = namespace.maps ??= {};
  if (maps.importLibrary) return;
  const libraries = new Set<string>();
  let scriptPromise: Promise<void> | undefined;
  const loadScript = () => scriptPromise ??= new Promise<void>((resolve, reject) => {
    // 微任務讓同一輪 importLibrary 呼叫合併所需程式庫。
    queueMicrotask(() => {
      const script = document.createElement('script');
      const params = new URLSearchParams({ key, v: 'weekly', language: 'zh-TW', region: 'TW', libraries: [...libraries].join(','), callback: 'google.maps.__ib__' });
      maps.__ib__ = resolve;
      script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
      script.nonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce ?? '';
      script.onerror = () => reject(new Error('Google 地圖程式庫無法載入'));
      document.head.append(script);
    });
  });
  maps.importLibrary = ((name: string) => {
    libraries.add(name);
    return loadScript().then(() => maps.importLibrary!(name));
  }) as typeof google.maps.importLibrary;
}

export function loadGoogleMaps(): Promise<void> {
  if (cached) return cached;
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY?.trim();
  if (typeof window === 'undefined' || !key) return Promise.reject(new Error('缺少瀏覽器地圖金鑰'));
  publish('loading');
  const authHost = window as Window & { gm_authFailure?: () => void };
  const previousAuthFailure = authHost.gm_authFailure;
  authHost.gm_authFailure = () => {
    reportGoogleFailure();
    previousAuthFailure?.();
  };
  cached = new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(reportGoogleFailure, 20000);
    const finish = () => { clearTimeout(timer); rejectLoad = undefined; };
    rejectLoad = (error) => { finish(); reject(error); };
    try {
      bootstrap(key);
      void Promise.all([google.maps.importLibrary('maps'), google.maps.importLibrary('marker')]).then(() => {
        finish();
        if (state === 'error') { reject(new Error('Google 地圖驗證失敗')); return; }
        publish('ready');
        resolve();
      }, (error: unknown) => {
        finish();
        publish('error');
        reject(error);
      });
    } catch (error) {
      finish();
      publish('error');
      reject(error);
    }
  });
  return cached;
}
