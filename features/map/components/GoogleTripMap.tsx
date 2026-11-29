'use client';

import { useEffect, useRef } from 'react';
import { useAppTheme } from '@/features/theme/useAppTheme';
import { getFitView, markerPresentation } from '../mapHelpers';
import type { MapPoint, TripMapProps } from '../mapTypes';

type MarkerRecord = {
  point: MapPoint;
  marker: google.maps.marker.AdvancedMarkerElement;
  button: HTMLButtonElement;
  dot: HTMLDivElement;
  events: AbortController;
};

// 以 DOM 安全寫入文字，避免地點名稱、副標或按鈕標籤被當成 HTML。
function popupContent(point: MapPoint) {
  const content = document.createElement('div');
  content.className = 'trip-map-popup';
  const name = document.createElement('div');
  name.className = 'trip-map-popup-name';
  name.textContent = point.name;
  content.append(name);
  if (point.sub) {
    const sub = document.createElement('div');
    sub.className = 'trip-map-popup-sub';
    sub.textContent = point.sub;
    content.append(sub);
  }
  if (point.action) {
    const action = point.action;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'trip-map-popup-action';
    button.disabled = !!action.done;
    button.textContent = action.done ? '✓ 已加入' : action.label;
    button.onclick = () => { if (!action.done) action.onClick(); };
    content.append(button);
  }
  return content;
}

export default function GoogleTripMap(props: TripMapProps & { onError: () => void }) {
  const { theme } = useAppTheme();
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const infoRef = useRef<google.maps.InfoWindow | null>(null);
  const records = useRef(new Map<string, MarkerRecord>());
  const activeId = useRef<string | null>(null);
  const lastFit = useRef<string | undefined>(undefined);
  const boundsListener = useRef<google.maps.MapsEventListener | null>(null);
  const camera = useRef<{ center: google.maps.LatLngLiteral; zoom: number } | null>(null);
  const latest = useRef(props);
  useEffect(() => { latest.current = props; });

  useEffect(() => {
    if (!container.current) return;
    const element = container.current;
    const markerRecords = records.current;
    let map: google.maps.Map;
    try {
      map = new google.maps.Map(element, {
        center: camera.current?.center ?? { lat: 23.75, lng: 120.95 },
        zoom: camera.current?.zoom ?? 8,
        mapId: process.env.NEXT_PUBLIC_GOOGLE_MAP_ID?.trim() || 'DEMO_MAP_ID',
        colorScheme: theme === 'aurora' ? google.maps.ColorScheme.DARK : google.maps.ColorScheme.LIGHT,
        gestureHandling: latest.current.gestureHandling ?? 'cooperative',
        mapTypeControl: false,
        streetViewControl: false,
      });
    } catch {
      latest.current.onError();
      return;
    }
    mapRef.current = map;
    infoRef.current = new google.maps.InfoWindow();
    const close = infoRef.current.addListener('closeclick', () => { activeId.current = null; });
    const idle = map.addListener('idle', () => {
      const center = map.getCenter();
      if (!center) return;
      camera.current = { center: center.toJSON(), zoom: map.getZoom() ?? 8 };
      latest.current.onViewChange?.(center.toJSON());
    });
    return () => {
      const center = map.getCenter();
      if (center) camera.current = { center: center.toJSON(), zoom: map.getZoom() ?? 8 };
      // 尚未完成的 fitBounds 在 Strict Mode 重掛或主題重建後需要重新套用。
      if (boundsListener.current) lastFit.current = undefined;
      boundsListener.current?.remove();
      boundsListener.current = null;
      close.remove();
      idle.remove();
      infoRef.current?.close();
      infoRef.current = null;
      activeId.current = null;
      markerRecords.forEach(({ marker, events }) => {
        events.abort();
        google.maps.event.clearInstanceListeners(marker);
        marker.map = null;
      });
      markerRecords.clear();
      google.maps.event.clearInstanceListeners(map);
      mapRef.current = null;
      element.replaceChildren();
    };
  }, [theme]);

  useEffect(() => {
    mapRef.current?.setOptions({ gestureHandling: props.gestureHandling ?? 'cooperative' });
  }, [props.gestureHandling, theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const ids = new Set(props.points.map((point) => point.id));
    records.current.forEach((record, id) => {
      if (ids.has(id)) return;
      if (activeId.current === id) {
        infoRef.current?.close();
        activeId.current = null;
      }
      record.events.abort();
      google.maps.event.clearInstanceListeners(record.marker);
      record.marker.map = null;
      records.current.delete(id);
    });
    props.points.forEach((point) => {
      let record = records.current.get(point.id);
      if (!record) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'trip-map-marker trip-map-google-marker';
        const dot = document.createElement('div');
        dot.setAttribute('aria-hidden', 'true');
        button.append(dot);
        const marker = new google.maps.marker.AdvancedMarkerElement({ map, position: { lat: point.lat, lng: point.lng }, content: button });
        record = { point, marker, button, dot, events: new AbortController() };
        records.current.set(point.id, record);
        const entry = record;
        const options = { signal: entry.events.signal };
        button.addEventListener('mouseenter', () => latest.current.onMarkerHover?.(entry.point.id), options);
        button.addEventListener('mouseleave', () => latest.current.onMarkerHover?.(null), options);
        button.addEventListener('focus', () => latest.current.onMarkerHover?.(entry.point.id), options);
        button.addEventListener('blur', () => latest.current.onMarkerHover?.(null), options);
        // 原生按鈕自動支援 Enter／Space；阻止事件傳給地圖，避免重複啟動。
        button.addEventListener('click', (event) => {
          event.stopPropagation();
          const current = entry.point;
          activeId.current = current.id;
          infoRef.current?.setContent(popupContent(current));
          infoRef.current?.open({ map, anchor: entry.marker, shouldFocus: false });
          latest.current.onMarkerClick?.(current.id);
        }, options);
        button.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
        }, options);
      }
      record.point = point;
      const presentation = markerPresentation(point);
      record.marker.position = { lat: point.lat, lng: point.lng };
      record.marker.title = presentation.accessibleLabel;
      record.button.setAttribute('aria-label', presentation.accessibleLabel);
      record.button.title = presentation.accessibleLabel;
      record.dot.textContent = presentation.label;
      record.dot.style.backgroundColor = presentation.color;
      record.dot.style.width = `${presentation.size}px`;
      record.dot.style.height = `${presentation.size}px`;
      // mutation／即時更新後，已開啟的視窗也同步已加入狀態與最新回呼。
      if (activeId.current === point.id) infoRef.current?.setContent(popupContent(point));
    });
  }, [props.points, theme]);

  useEffect(() => {
    records.current.forEach(({ marker, button }, id) => {
      const highlighted = id === props.highlightedId;
      button.classList.toggle('is-highlighted', highlighted);
      marker.zIndex = highlighted ? 1000 : null;
    });
  }, [props.highlightedId, props.points, theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !props.route || props.route.length < 2) return;
    const color = getComputedStyle(document.documentElement).getPropertyValue('--color-primary-strong').trim();
    const polyline = new google.maps.Polyline({
      map,
      path: props.route.map(([lat, lng]) => ({ lat, lng })),
      strokeColor: color || '#0F6E56', strokeWeight: 4, strokeOpacity: 0.75,
    });
    return () => { polyline.setMap(null); google.maps.event.clearInstanceListeners(polyline); };
  }, [props.route, theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || props.fitKey === undefined || props.fitKey === lastFit.current) return;
    const view = getFitView(props.points);
    if (!view) return;
    lastFit.current = props.fitKey;
    boundsListener.current?.remove();
    boundsListener.current = null;
    if (view.kind === 'center') {
      map.setCenter(view.center);
      map.setZoom(view.zoom);
    } else {
      const bounds = new google.maps.LatLngBounds();
      view.points.forEach((point) => bounds.extend(point));
      boundsListener.current = google.maps.event.addListenerOnce(map, 'idle', () => {
        if ((map.getZoom() ?? 0) > view.maxZoom) map.setZoom(view.maxZoom);
        boundsListener.current = null;
      });
      map.fitBounds(bounds, view.padding);
    }
  }, [props.points, props.fitKey, theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !props.focus) return;
    // 新的定位要求優先於尚未完成的 fitBounds 縮放限制。
    boundsListener.current?.remove();
    boundsListener.current = null;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) map.setCenter(props.focus);
    else map.panTo(props.focus);
    map.setZoom(Math.max(map.getZoom() ?? 8, 15));
  }, [props.focus, theme]);

  return <div ref={container} className={`trip-map-google ${props.className ?? 'w-full h-full'}`} style={{ minHeight: props.minHeight ?? 200 }} />;
}
