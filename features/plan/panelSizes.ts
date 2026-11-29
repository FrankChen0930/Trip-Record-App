export const DEFAULT_PANEL_SIZES = { map: 2 / 3, bucket: 256, mobile: 38 };
export const DIVIDERS_WIDTH = 24;
export const MIN_DESKTOP_WIDTH = (320 + 200 + DIVIDERS_WIDTH) / 0.75;
export type PanelSizes = typeof DEFAULT_PANEL_SIZES;

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function desktopBounds(containerWidth: number, bucket: number, map: number) {
  const width = Math.max(MIN_DESKTOP_WIDTH, containerWidth);
  // 輸入可能來自較寬視窗；先保留其他面板的最低空間再算上限。
  const available = width - DIVIDERS_WIDTH - 320;
  const safeBucket = clamp(bucket, 200, Math.min(420, available - width * 0.25));
  const safeMap = clamp(map, 0.25, Math.min(0.75, (available - 200) / width));
  return {
    width,
    map: { min: 0.25, max: Math.min(0.75, (available - safeBucket) / width) },
    bucket: { min: 200, max: Math.max(200, Math.min(420, available - safeMap * width)) },
  };
}

export function clampDesktop(sizes: Pick<PanelSizes, 'map' | 'bucket'>, width: number) {
  const bucket = clamp(sizes.bucket, 200, desktopBounds(width, 200, 0.25).bucket.max);
  return { bucket, map: clamp(sizes.map, 0.25, desktopBounds(width, bucket, 0.25).map.max) };
}

export function stepSize(value: number, key: string, min: number, max: number, step: number, invert = false) {
  if (key === 'Home') return min;
  if (key === 'End') return max;
  const delta = invert ? -step : step;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return clamp(value - delta, min, max);
  if (key === 'ArrowRight' || key === 'ArrowDown') return clamp(value + delta, min, max);
  return null;
}

export function readPanelSizes(raw: string | null): PanelSizes {
  try {
    const value: unknown = JSON.parse(raw ?? 'null');
    if (!value || typeof value !== 'object') return { ...DEFAULT_PANEL_SIZES };
    const sizes = value as Record<string, unknown>;
    const read = (key: keyof PanelSizes, min: number, max: number) => {
      const v = sizes[key];
      return typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : DEFAULT_PANEL_SIZES[key];
    };
    return { map: read('map', 0.25, 0.75), bucket: read('bucket', 200, 420), mobile: read('mobile', 20, 70) };
  } catch {
    return { ...DEFAULT_PANEL_SIZES };
  }
}
