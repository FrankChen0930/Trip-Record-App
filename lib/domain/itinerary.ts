/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Spec §4.3. */
// @ts-expect-error TS5097: Node type-stripping requires explicit .ts imports.
import { toEpoch, isLocalDate } from './time.ts';
import type { LocalDateTime } from './time.ts';
export const constraintKinds = ['fixed_time', 'fixed_date', 'preferred_slot', 'flexible', 'must_schedule'] as const;
export type ConstraintKind = typeof constraintKinds[number];
export interface TimelineItem {
  id: string; planId: string; date: string; start?: LocalDateTime; end?: LocalDateTime;
  placeId?: string; participantIds: readonly string[]; category: string; transport?: string;
  constraint: ConstraintKind; mustSchedule: boolean; booked: boolean; backup: boolean; backupSelected: boolean;
  note?: string; sortOrder?: number; links?: readonly string[];
}
export function createTimelineItem(input: Omit<TimelineItem, 'participantIds'> & { participantIds?: readonly string[] }, allMemberIds: readonly string[]): TimelineItem {
  if (!isLocalDate(input.date) || !input.id || !input.planId || (input.start && input.start.date !== input.date)) throw new Error('Invalid item');
  if (input.end && !input.start) throw new Error('End requires start');
  if (input.start) toEpoch(input.start);
  if (input.end && input.start && toEpoch(input.end) <= toEpoch(input.start)) throw new Error('Invalid interval');
  const participantIds = [...new Set(input.participantIds ?? allMemberIds)];
  if (participantIds.some(id => !allMemberIds.includes(id))) throw new Error('Unknown participant');
  return { ...input, participantIds };
}
export function includedInCost(item: TimelineItem): boolean { return !item.backup || item.backupSelected; }
export interface Conflict { itemIds: [string, string]; memberIds: string[]; warning: 'member_overlap'; protectedItemIds: string[] }
export function detectConflicts(items: readonly TimelineItem[]): Conflict[] {
  const result: Conflict[] = [];
  const active = items.filter(i => includedInCost(i) && i.start && i.end);
  for (let i = 0; i < active.length; i++) for (let j = i + 1; j < active.length; j++) {
    const a = active[i], b = active[j];
    if (a.planId !== b.planId) continue;
    const members = a.participantIds.filter(id => b.participantIds.includes(id));
    if (members.length && toEpoch(a.start!) < toEpoch(b.end!) && toEpoch(b.start!) < toEpoch(a.end!)) result.push({ itemIds: [a.id, b.id], memberIds: [...new Set(members)].sort(), warning: 'member_overlap', protectedItemIds: [a, b].filter(item => item.booked || item.constraint === 'fixed_time' || item.constraint === 'fixed_date').map(item => item.id) });
  }
  return result;
}
/** Report only. Never move or delete even flexible items. */
export function tripDateChange(items: readonly TimelineItem[], start: string, end: string): { outsideItemIds: string[] } {
  if (!isLocalDate(start) || !isLocalDate(end) || start > end) throw new Error('Invalid trip range');
  return { outsideItemIds: items.filter(i => i.date < start || i.date > end || (i.end && (i.end.date < start || i.end.date > end))).map(i => i.id) };
}
