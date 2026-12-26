import { dateDifference } from '../../lib/domain/time.ts';
import type { LodgingHint } from './lodging.ts';

export interface LodgingHintGroup {
  key: string;
  start: string;
  end: string;
  nights: number;
  kind: LodgingHint['kind'];
  names: string[];
  memberIds: string[];
}

/** Merge calendar nights only when the warning and the complete group of people match. */
export function groupLodgingHints(hints: readonly LodgingHint[]): LodgingHintGroup[] {
  const byDate = new Map<string, LodgingHintGroup>();
  for (const hint of hints) {
    const names = hint.kind === 'overlap' ? [...hint.names].sort() : [...hint.names];
    const key = JSON.stringify([hint.date, hint.kind, names]);
    const group = byDate.get(key) ?? {
      key, start: hint.date, end: hint.date, nights: 1, kind: hint.kind, names, memberIds: [],
    };
    if (!group.memberIds.includes(hint.memberId)) group.memberIds.push(hint.memberId);
    byDate.set(key, group);
  }
  const result: LodgingHintGroup[] = [];
  const latest = new Map<string, LodgingHintGroup>();
  for (const group of [...byDate.values()].sort((a, b) => a.start.localeCompare(b.start) || a.key.localeCompare(b.key))) {
    group.memberIds.sort();
    const signature = JSON.stringify([group.kind, group.names, group.memberIds]);
    const previous = latest.get(signature);
    if (group.kind !== 'change' && previous && dateDifference(previous.end, group.start) === 1) {
      previous.end = group.end;
      previous.nights++;
    } else {
      result.push(group);
      latest.set(signature, group);
    }
  }
  return result;
}
