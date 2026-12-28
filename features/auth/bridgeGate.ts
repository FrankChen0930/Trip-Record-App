export function bridgeGate({ pathname, loading }: { pathname: string; loading: boolean }): 'children' | 'loading' | 'continue' {
  if (pathname === '/login') return 'children';
  if (loading) return 'loading';
  if (pathname === '/oauth/authorize') return 'children';
  return 'continue';
}
