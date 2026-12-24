// Hotfix C: no application Postgres Changes channels. Owner publication review is separate.
export const REALTIME_ENABLED = false;
export const REFRESH_INTERVAL_MS = 20_000;
export function canOpenRealtime(memberId: string | undefined, tripId: string | undefined) {
  return REALTIME_ENABLED && !!memberId && !!tripId;
}
export function visibleRefreshInterval() {
  return typeof document !== 'undefined' && document.visibilityState === 'visible'
    ? REFRESH_INTERVAL_MS : false;
}
export const travelRefreshOptions = {
  refetchOnWindowFocus: 'always' as const,
  refetchInterval: visibleRefreshInterval,
  refetchIntervalInBackground: false,
};
