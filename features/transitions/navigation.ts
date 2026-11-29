export type TransitionKind = 'trip-open' | 'page';

type Click = {
  button: number; defaultPrevented?: boolean; ctrlKey?: boolean; metaKey?: boolean;
  shiftKey?: boolean; altKey?: boolean; target?: string; download?: boolean;
};

const normalizePath = (path: string) => path.replace(/\/+$/, '') || '/';

export function shouldInterceptClick(event: Click, href: string, currentPath: string, origin: string): boolean {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.download) return false;
  if (event.target && event.target.toLowerCase() !== '_self') return false;
  try {
    const url = new URL(href, new URL(currentPath, origin));
    return /^https?:$/.test(url.protocol) && url.origin === origin && normalizePath(url.pathname) !== normalizePath(currentPath);
  } catch { return false; }
}

export function selectTransitionKind(currentPath: string, targetPath: string, kind?: TransitionKind): TransitionKind {
  return kind ?? (currentPath === '/' && /^\/trip\/[^/]+\/?$/.test(targetPath) ? 'trip-open' : 'page');
}
