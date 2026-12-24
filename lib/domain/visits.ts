/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Spec §3.4. No GPS required. */
// @ts-expect-error TS5097: Node type-stripping requires explicit .ts imports.
import { isLocalDate } from './time.ts';
export interface PlannedVisit { id: string; date: string; placeId?: string; participantIds: readonly string[]; cancelled?: boolean }
export interface ActualVisit { id: string; plannedItemId?: string; placeId: string; date: string; memberId: string; status: 'visited' | 'not_visited' | 'pending'; registrarMemberId: string; selfCorrected: boolean; registeredAt: string; actualTime?: string; expenseIds?: readonly string[] }
export interface PrivateVisitReview { visitId: string; memberId: string; rating?: number; note?: string; revisit?: boolean; photoIds?: readonly string[] }
export interface VisitAdjustment { plannedItemId: string; memberId: string; attended: boolean }
export function confirmDay(existing: readonly ActualVisit[], planned: readonly PlannedVisit[], date: string, mode: 'all' | 'adjusted' | 'later', registrarMemberId: string, now: string, canRegister: boolean, adjustments: readonly VisitAdjustment[] = []): ActualVisit[] {
  if (!canRegister || !registrarMemberId) throw new Error('Permission denied');
  if (!isLocalDate(date)) throw new Error('Invalid date');
  if (mode === 'later') return [...existing];
  const result = existing.map(v => ({ ...v }));
  for (const item of planned.filter(p => p.date === date && p.placeId)) for (const memberId of new Set(item.participantIds)) {
    const index = result.findIndex(v => v.plannedItemId === item.id && v.memberId === memberId);
    if (index >= 0 && (result[index].selfCorrected || result[index].status !== 'pending')) continue;
    const adjustment = mode === 'adjusted' ? adjustments.find(a => a.plannedItemId === item.id && a.memberId === memberId) : undefined;
    const status = item.cancelled || adjustment?.attended === false ? 'not_visited' : 'visited';
    const value: ActualVisit = { id: index >= 0 ? result[index].id : `visit:${JSON.stringify([item.id, memberId])}`, plannedItemId: item.id, placeId: item.placeId!, date, memberId, status, registrarMemberId, selfCorrected: false, registeredAt: now };
    if (index >= 0) result[index] = value; else result.push(value);
  }
  return result;
}
export function selfCorrectVisit(existing: readonly ActualVisit[], visitId: string, actorMemberId: string, status: ActualVisit['status'], now: string): ActualVisit[] {
  const current = existing.find(v => v.id === visitId);
  if (!current || current.memberId !== actorMemberId) throw new Error('Only self can correct');
  return existing.map(v => v.id === visitId ? { ...v, status, selfCorrected: true, registrarMemberId: actorMemberId, registeredAt: now } : v);
}
export function registerVisit(existing: readonly ActualVisit[], visit: ActualVisit, canRegister: boolean): ActualVisit[] {
  if (!canRegister || !isLocalDate(visit.date) || !visit.registrarMemberId) throw new Error('Invalid registration');
  const prior = existing.find(v => v.id === visit.id);
  if (prior) { if (prior.memberId !== visit.memberId || prior.placeId !== visit.placeId || prior.date !== visit.date) throw new Error('Visit ID conflict'); return [...existing]; }
  if (visit.selfCorrected && visit.registrarMemberId !== visit.memberId) throw new Error('Cannot proxy self correction');
  return [...existing, { ...visit }];
}
export function visitCounts(visits: readonly ActualVisit[], memberId: string) {
  const actual = [...new Map(visits.filter(v => v.memberId === memberId && v.status === 'visited').map(v => [v.id, v])).values()];
  return { distinctPlaces: new Set(actual.map(v => v.placeId)).size, visitCount: actual.length };
}
