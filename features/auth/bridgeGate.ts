export function bridgeGate({ pathname, loading }: { pathname: string; loading: boolean }): 'children' | 'loading' | 'continue' {
  if (pathname === '/login') return 'children';
  if (loading) return 'loading';
  if (pathname === '/oauth/authorize' || /^\/ai-confirm\/[0-9a-f-]{36}$/i.test(pathname) || /^\/trip\/[0-9a-f-]{36}\/ai-confirm\/[0-9a-f-]{36}$/i.test(pathname)) return 'children';
  return 'continue';
}
