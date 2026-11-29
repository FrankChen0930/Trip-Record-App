export type GoogleLoadState = 'idle' | 'loading' | 'ready' | 'error';

export function selectMapProvider(key: string | undefined, state: GoogleLoadState) {
  if (!key?.trim() || state === 'error') return 'leaflet';
  return state === 'ready' ? 'google' : 'loading';
}

type Coordinate = { lat: number; lng: number };
export function getFitView(points: Coordinate[]) {
  if (!points.length) return null;
  if (points.length === 1) return { kind: 'center' as const, center: { lat: points[0].lat, lng: points[0].lng }, zoom: 15 };
  return { kind: 'bounds' as const, points: points.map(({ lat, lng }) => ({ lat, lng })), padding: 48, maxZoom: 15 };
}

export function markerPresentation(point: { name: string; number?: number; color?: string }) {
  const numbered = point.number !== undefined;
  return {
    color: point.color ?? '#1D9E75',
    label: numbered ? String(point.number) : '',
    size: numbered ? 28 : 14,
    accessibleLabel: `${numbered ? `第 ${point.number} 站 ` : ''}${point.name}`,
  };
}
