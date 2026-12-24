export function authorizationFailure(error: unknown): 'maintenance' | 'failed' {
  if (!error || typeof error !== 'object') return 'failed';
  const failure = error as { status?: number; code?: string; message?: string; details?: string };
  // A missing compatibility RPC is handled separately, never as a service outage.
  if (failure.code === 'PGRST202') return 'failed';
  if (failure.status === 404 || failure.status === 503 || failure.code === 'PGRST000' || failure.code === 'PGRST001' || failure.code === 'PGRST002') return 'maintenance';
  return /failed to fetch|fetch failed|networkerror|network request failed|load failed/i.test(`${failure.message ?? ''} ${failure.details ?? ''}`) ? 'maintenance' : 'failed';
}
