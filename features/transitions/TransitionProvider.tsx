'use client';

import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { selectTransitionKind, type TransitionKind } from './navigation';
import { acquireTransition } from './transitionLock';
import { waitForRouteCommit } from './routeCommit';

type Options = { origin?: { x: number; y: number }; sourceEl?: Element; kind?: TransitionKind; scroll?: boolean; replace?: boolean };
type Navigate = (href: string, options?: Options) => void;
const TransitionContext = createContext<Navigate | null>(null);

export function TransitionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const pending = useRef<{ pathname: string; commit: () => void; cancel: () => void } | null>(null);
  const active = useRef<{ transition: ViewTransition; cleanup: () => void; cancelNavigation: () => void } | null>(null);

  useEffect(() => {
    if (pending.current?.pathname === pathname) pending.current.commit();
  }, [pathname]);

  useEffect(() => () => {
    active.current?.cancelNavigation();
    pending.current?.cancel();
    active.current?.transition.skipTransition();
    active.current?.cleanup();
  }, []);

  const navigateWithTransition = useCallback<Navigate>((href, options = {}) => {
    const push = () => options.replace ? router.replace(href, { scroll: options.scroll }) : router.push(href, { scroll: options.scroll });
    const target = new URL(href, window.location.href);
    if (active.current) {
      active.current.cancelNavigation();
      pending.current?.cancel();
      active.current.transition.skipTransition();
      push();
      return;
    }
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches || target.pathname === pathname) {
      push();
      return;
    }
    const release = acquireTransition();
    // 快速連點仍需導航，但不再啟動另一個轉場。
    if (!release) {
      push();
      return;
    }
    const root = document.documentElement;
    const kind = selectTransitionKind(pathname, target.pathname, options.kind);
    const theme = root.dataset.appTheme ?? 'sky';
    const cover = kind === 'trip-open' && theme !== 'sky'
      ? options.sourceEl?.querySelector<HTMLElement>('[data-trip-cover]') : null;
    const previousName = cover?.style.viewTransitionName ?? '';
    let pushed = false;
    let cancelled = false;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      pending.current?.cancel();
      if (cover) cover.style.viewTransitionName = previousName;
      delete root.dataset.vt;
      delete root.dataset.vtTheme;
      delete root.dataset.vtStage;
      for (const name of ['--vt-x', '--vt-y', '--vt-radius']) root.style.removeProperty(name);
      active.current = null;
      release();
    };
    root.dataset.vt = kind;
    root.dataset.vtTheme = theme;
    root.dataset.vtStage = 'source';
    const x = options.origin?.x ?? innerWidth / 2;
    const y = options.origin?.y ?? innerHeight / 2;
    root.style.setProperty('--vt-x', `${x}px`);
    root.style.setProperty('--vt-y', `${y}px`);
    root.style.setProperty('--vt-radius', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
    if (cover) cover.style.viewTransitionName = 'trip-cover';
    try {
      const transition = document.startViewTransition(async () => {
        if (cancelled) return;
        // 舊快照完成後先移除來源名稱，目標封面才可使用相同名稱。
        if (cover) cover.style.viewTransitionName = previousName;
        root.dataset.vtStage = 'target';
        const wait = waitForRouteCommit(callback => requestAnimationFrame(callback), cancelAnimationFrame);
        const entry = { pathname: target.pathname, commit: wait.commit, cancel: wait.cancel };
        pending.current = entry;
        try {
          pushed = true;
          push();
          await wait.promise;
        } finally {
          wait.cancel();
          if (pending.current === entry) pending.current = null;
        }
      });
      active.current = { transition, cleanup, cancelNavigation: () => { cancelled = true; } };
      void transition.ready.catch(() => {});
      void transition.updateCallbackDone.catch(() => {});
      const finish = () => {
        cleanup();
        if (!pushed && !cancelled) push();
      };
      void transition.finished.then(finish, finish);
    } catch {
      cleanup();
      if (!pushed && !cancelled) push();
    }
  }, [pathname, router]);

  return <TransitionContext.Provider value={navigateWithTransition}>{children}</TransitionContext.Provider>;
}

export function useTransitionNavigation() {
  return useContext(TransitionContext);
}
