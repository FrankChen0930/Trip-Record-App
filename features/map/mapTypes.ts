export interface MapPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  color?: string;   // marker 底色（預設湖水青）
  number?: number;  // 顯示編號；未給則畫小圓點
  sub?: string;     // popup 副標（時間 / 地址）
  action?: { label: string; onClick: () => void; done?: boolean };
}

export interface TripMapProps {
  gestureHandling?: 'cooperative' | 'greedy' | 'auto' | 'none';
  points: MapPoint[];
  route?: [number, number][];   // 依序連線的座標（當日路線）
  fitKey?: string;              // 值改變時重新 fitBounds 到所有 points
  focus?: { lat: number; lng: number } | null; // 指定時 flyTo
  onViewChange?: (center: { lat: number; lng: number }) => void;
  className?: string;
  minHeight?: number;
  highlightedId?: string | null;
  onMarkerHover?: (id: string | null) => void;
  onMarkerClick?: (id: string) => void;
}

