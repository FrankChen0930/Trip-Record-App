/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Spec §6.2. */
// @ts-expect-error TS5097: Node type-stripping requires explicit .ts imports.
import { dateDifference, isLocalDate } from './time.ts';
export const sourcePlatforms = ['manual', 'friend', 'map', 'instagram', 'threads', 'facebook', 'youtube', 'tiktok', 'blog', 'official', 'ai', 'file', 'historical_visit'] as const;
export type SourcePlatform = typeof sourcePlatforms[number];
export interface SourceRecord { id: string; platform: SourcePlatform; url?: string; title?: string; provider?: string; obtainedOn: string; lastVerifiedOn?: string; description?: string; visibility: 'public' | 'personal' | 'group' | 'trip'; scopeId?: string; compiler?: string; citedSourceIds?: readonly string[]; publishedOn?: string }
export interface FieldAttribution { field: string; claims: readonly { sourceId: string; value: unknown }[]; adopted?: { sourceId: string; value: unknown } }
export const freshnessDays = { name: 180, address: 180, hours: 30, menu: 30, price: 30, tickets: 30, reservation: 30, status: 30, general_transport: 14 } as const;
export type FreshnessField = keyof typeof freshnessDays;
export type SourceBadge = 'official' | 'consistent' | 'unverified' | 'ai_estimate' | 'user_provided' | 'stale';
export function sourceBadges(source: SourceRecord, field: FreshnessField, now: string, other: readonly SourceBadge[] = []): SourceBadge[] {
  if (!isLocalDate(now)) throw new Error('Invalid reference date');
  const badges = new Set<SourceBadge>(other.filter(b => b !== 'stale'));
  if (source.platform === 'official') badges.add('official');
  if (source.platform === 'ai') badges.add('ai_estimate');
  if (!source.lastVerifiedOn) badges.add('unverified');
  else if (dateDifference(source.lastVerifiedOn, now) >= freshnessDays[field]) badges.add('stale');
  return [...badges];
}
export type VerificationStatus = 'normal' | 'changed' | 'reservation_required' | 'closed_on_day' | 'closed' | 'unconfirmed';
export function recordVerification(source: SourceRecord, status: VerificationStatus, checkedOn: string): SourceRecord {
  if (!isLocalDate(checkedOn)) throw new Error('Invalid check date');
  if (status === 'unconfirmed') return { ...source };
  if (source.lastVerifiedOn && checkedOn < source.lastVerifiedOn) throw new Error('Verification date regressed');
  return { ...source, lastVerifiedOn: checkedOn };
}
export interface SourceScope { visibility: Exclude<SourceRecord['visibility'], 'public'>; id: string }
export function visibleSources(sources: readonly SourceRecord[], permittedScopes: readonly SourceScope[], publicOnly = false): SourceRecord[] {
  return sources.filter(s => s.visibility === 'public' || (!publicOnly && !!s.scopeId && permittedScopes.some(scope => scope.visibility === s.visibility && scope.id === s.scopeId)));
}
export function visibleAttribution(attribution: FieldAttribution, visibleSourceIds: readonly string[]): FieldAttribution {
  return { field: attribution.field, claims: attribution.claims.filter(c => visibleSourceIds.includes(c.sourceId)), ...(attribution.adopted && visibleSourceIds.includes(attribution.adopted.sourceId) ? { adopted: attribution.adopted } : {}) };
}
