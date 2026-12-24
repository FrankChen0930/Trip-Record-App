/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Spec §3.2. */
export const candidateIntents = ['discuss', 'want', 'must', 'backup', 'rejected'] as const;
export type CandidateIntent = typeof candidateIntents[number];
export interface Candidate { id: string; placeId: string; intent: CandidateIntent; listIds: readonly string[]; note?: string; sourceIds?: readonly string[]; ticketIds?: readonly string[] }
export interface ScheduleLink { itemId: string; candidateId: string; planId: string }
export function addToList(candidate: Candidate, listId: string): Candidate { return { ...candidate, listIds: [...new Set([...candidate.listIds, listId])] }; }
export function removeFromList(candidate: Candidate, listId: string): Candidate { return { ...candidate, listIds: candidate.listIds.filter(id => id !== listId) }; }
export function candidateState(candidate: Candidate, links: readonly ScheduleLink[], currentPlanId: string): CandidateIntent | 'scheduled' {
  return links.some(link => link.candidateId === candidate.id && link.planId === currentPlanId) ? 'scheduled' : candidate.intent;
}
export function schedule(links: readonly ScheduleLink[], link: ScheduleLink): ScheduleLink[] {
  if (links.some(l => l.itemId === link.itemId && (l.planId !== link.planId || l.candidateId !== link.candidateId))) throw new Error('Item already linked');
  return links.some(l => l.itemId === link.itemId) ? [...links] : [...links, { ...link }];
}
export function unschedule(links: readonly ScheduleLink[], itemId: string): ScheduleLink[] { return links.filter(link => link.itemId !== itemId); }
