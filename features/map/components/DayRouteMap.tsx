'use client';

import { useMemo } from 'react';
import dynamic from 'next/dynamic';
import { MapPin } from 'lucide-react';
import type { ItineraryItem } from '@/lib/types';
import type { MapPoint } from './TripMap';
import { numberedPoints, classifyStop } from '@/features/itinerary/detail';

// Leaflet 不能 SSR，動態載入
const TripMap = dynamic(() => import('./TripMap'), {
  ssr: false,
  loading: () => <div className="w-full h-full animate-pulse bg-[var(--color-primary-soft)]/40" />,
});

// Trip 主頁「當日地圖」卡片：把當天有座標的行程點按時間標號、連成路線。
// 一個座標點都沒有時整張卡不出現（舊資料不強制回填）。
export default function DayRouteMap({ items, className = 'h-[280px]', highlightedId, onMarkerHover, onMarkerClick }: {
  items: ItineraryItem[];
  className?: string;
  highlightedId?: string | null;
  onMarkerHover?: (id: string | null) => void;
  onMarkerClick?: (id: string) => void;
}) {
  const points = useMemo<MapPoint[]>(() => numberedPoints(items).map(point => ({
    ...point, color: classifyStop(items[point.number - 1]).color,
  })), [items]);

  const route = useMemo(() => points.map((p) => [p.lat, p.lng] as [number, number]), [points]);
  const fitKey = points.map(p => `${p.id}:${p.lat},${p.lng}`).join('|');

  if (points.length === 0) return null;

  return (
    <div className={`relative isolate rounded-[22px] overflow-hidden border border-[var(--color-border-hairline)] shadow-[0_8px_30px_var(--color-shadow)] bg-surface ${className}`}>
      <TripMap minHeight={0} highlightedId={highlightedId} onMarkerHover={onMarkerHover} onMarkerClick={onMarkerClick} points={points} route={route} fitKey={fitKey} className="w-full h-full" />
      <div className="absolute top-3 left-3 z-[500] flex items-center gap-1.5 bg-surface/90 backdrop-blur px-3 py-1.5 rounded-xl shadow-sm border border-[var(--color-border-hairline)]">
        <MapPin className="w-3.5 h-3.5 text-[var(--color-primary)]" />
        <span className="text-xs font-bold text-[var(--color-ink)] tracking-normal">當日路線・{points.length} 個定位點</span>
      </div>
    </div>
  );
}
