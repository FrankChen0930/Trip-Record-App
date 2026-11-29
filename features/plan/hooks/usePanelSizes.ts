'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { clamp, clampDesktop, DEFAULT_PANEL_SIZES, desktopBounds, readPanelSizes, type PanelSizes } from '../panelSizes';

const STORAGE_KEY = 'plan-panel-sizes:v1';
export type PanelName = keyof PanelSizes;

export function usePanelSizes() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState({ ...DEFAULT_PANEL_SIZES });
  const [width, setWidth] = useState(1200);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // 首次輸出使用預設值，掛載後才讀取瀏覽器儲存與容器尺寸。
    const frame = requestAnimationFrame(() => {
      let stored = { ...DEFAULT_PANEL_SIZES };
      try { stored = readPanelSizes(localStorage.getItem(STORAGE_KEY)); } catch { /* 儲存不可用時使用預設值。 */ }
      setSizes(stored);
      setReady(true);
    });
    const measure = () => {
      if (containerRef.current) setWidth(containerRef.current.clientWidth);
    };
    const observer = new ResizeObserver(measure);
    if (containerRef.current) observer.observe(containerRef.current);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(sizes)); } catch { /* 無法儲存不影響縮放。 */ }
  }, [sizes, ready]);

  const desktop = clampDesktop(sizes, width);
  const bounds = desktopBounds(width, desktop.bucket, desktop.map);
  const values = { ...desktop, mobile: sizes.mobile };
  const limits = { map: bounds.map, bucket: bounds.bucket, mobile: { min: 20, max: 70 } };
  const change = (panel: PanelName, value: number) => {
    setSizes(current => ({ ...current, [panel]: clamp(value, limits[panel].min, limits[panel].max) }));
  };
  const reset = (panel: PanelName) => change(panel, DEFAULT_PANEL_SIZES[panel]);
  const style = {
    '--plan-map-width': `${desktop.map * 100}%`,
    '--plan-bucket-width': `${desktop.bucket}px`,
    '--plan-map-height': `${sizes.mobile}vh`,
  } as CSSProperties;
  return { containerRef, style, values, limits, change, reset, width: bounds.width };
}
