import type { SupabaseClient } from '@supabase/supabase-js';
import { ServerDataError } from './errors.ts';
/** DRAFT metadata contract: size/uploader/thumbnail/recycle fields are NOT production-verified. */
export interface UsagePhoto {
  id: string; tripId: string; groupId: string | null; storagePath: string | null; isStorage: boolean;
  sizeBytes?: number | null; thumbnailPath?: string | null; thumbnailBytes?: number | null;
  uploaderMemberId?: string | null; recycled?: boolean;
}
export interface UsageConfig { referenceBytes: number | null; thresholds: readonly [number, number, number] }
export const DEFAULT_USAGE_CONFIG: UsageConfig = { referenceBytes: null, thresholds: [70, 85, 95] };
export interface UsageBucket { id: string; photoCount: number; objectCount: number; originalBytes: number | null; thumbnailBytes: number | null; recycledBytes: number | null; totalBytes: number | null; warning: 'unknown' | 'normal' | 'notice' | 'warning' | 'critical' }
const bytes = (n: number | null | undefined) => Number.isSafeInteger(n) && n! >= 0 ? n! : null;
function bucket(id: string, rows: readonly UsagePhoto[], config: UsageConfig): UsageBucket {
  const objects = new Map<string, { size: number | null; kind: 'original' | 'thumbnail'; recycled: boolean }>();
  const add = (key: string, size: number | null, kind: 'original' | 'thumbnail', recycled: boolean) => {
    const previous = objects.get(key);
    // Conflicting size reports stay unknown; a live reference prevents counting as trash.
    objects.set(key, { size: previous && previous.size !== size ? null : size, kind: previous?.kind ?? kind, recycled: previous ? previous.recycled && recycled : recycled });
  };
  for (const row of rows) {
    if (!row.isStorage || !row.storagePath) continue; // External links contribute zero owned bytes.
    add(row.storagePath, bytes(row.sizeBytes), 'original', !!row.recycled);
    if (row.thumbnailPath) add(row.thumbnailPath, bytes(row.thumbnailBytes), 'thumbnail', !!row.recycled);
  }
  const sum = (filter: (v: { kind: string; recycled: boolean }) => boolean) => {
    const selected = [...objects.values()].filter(filter);
    return selected.some(v => v.size === null) ? null : selected.reduce((s, v) => s + v.size!, 0);
  };
  const stored = rows.filter(r => r.isStorage && r.storagePath);
  // undefined = not collected; null thumbnailPath explicitly means no thumbnail.
  const unknownThumbnails = stored.some(r => r.thumbnailPath === undefined);
  const unknownRecycle = stored.some(r => r.recycled === undefined);
  const totalBytes = unknownThumbnails ? null : sum(() => true);
  const percent = totalBytes === null || config.referenceBytes === null ? null : totalBytes / config.referenceBytes * 100;
  return { id, photoCount: rows.length, objectCount: objects.size, originalBytes: sum(v => v.kind === 'original'), thumbnailBytes: unknownThumbnails ? null : sum(v => v.kind === 'thumbnail'), recycledBytes: unknownRecycle ? null : sum(v => v.recycled), totalBytes,
    warning: percent === null ? 'unknown' : percent >= config.thresholds[2] ? 'critical' : percent >= config.thresholds[1] ? 'warning' : percent >= config.thresholds[0] ? 'notice' : 'normal' };
}
/** No storage calls and no quota decisions. Shared keys counted once within each aggregation. */
export function computeStorageUsage(rows: readonly UsagePhoto[], config = DEFAULT_USAGE_CONFIG, at = new Date().toISOString()) {
  if (config.referenceBytes !== null && (bytes(config.referenceBytes) === null || config.referenceBytes <= 0) || config.thresholds.length !== 3 || config.thresholds.some((t, i) => !Number.isFinite(t) || t <= 0 || t > 100 || i > 0 && t <= config.thresholds[i - 1])) throw new ServerDataError('INVALID_THRESHOLDS', 400);
  const grouped = (key: (r: UsagePhoto) => string) => [...new Set(rows.map(key))].map(id => bucket(id, rows.filter(r => key(r) === id), config));
  return { at, source: 'photo-row metadata (DRAFT); not provider inventory', actualStoredBytes: null, metadataStatus: 'DRAFT' as const,
    config, total: bucket('all', rows, config), trips: grouped(r => r.tripId), groups: grouped(r => r.groupId ?? 'unknown'), uploaders: grouped(r => r.uploaderMemberId ?? 'unknown') };
}
export async function loadStorageUsage(client: SupabaseClient, config = DEFAULT_USAGE_CONFIG) {
  const { data, error } = await client.rpc('app_storage_usage_rows');
  if (error) throw new ServerDataError('USAGE_UNAVAILABLE', 503);
  return { ...computeStorageUsage(data as UsagePhoto[], config), rows: data as UsagePhoto[] };
}
