// Origin is an additional browser guard. Routes also require server-verified bearer auth.
export function isAllowedOrigin(req: Request, allowedOrigins: string, development: boolean): boolean {
  const source = req.headers.get('origin') ?? req.headers.get('referer');
  if (!source) return false;
  try {
    const url = new URL(source);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;
    if (url.host.toLowerCase() === req.headers.get('host')?.toLowerCase()) return true;
    if (development && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return true;
    return allowedOrigins.split(',').some((entry) => {
      try { return new URL(entry.trim()).origin === url.origin; } catch { return false; }
    });
  } catch {
    return false;
  }
}

export function checkOrigin(req: Request): Response | null {
  return isAllowedOrigin(req, process.env.ALLOWED_ORIGINS ?? '', process.env.NODE_ENV === 'development')
    ? null
    : Response.json({ error: 'ORIGIN_FORBIDDEN' }, { status: 403 });
}
