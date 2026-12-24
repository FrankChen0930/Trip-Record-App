/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Spec §3.3. */
export const voteLevels = [3, 2, 0, -1, -3] as const;
export type VoteLevel = typeof voteLevels[number];
export interface Voter { memberId: string; bound: boolean; canVote: boolean }
export interface Vote { candidateId: string; memberId: string; level: VoteLevel }
export function setVote(votes: readonly Vote[], candidateId: string, actor: Voter, level: VoteLevel | null): Vote[] {
  if (!actor.bound || !actor.canVote) throw new Error('Cannot vote');
  if (level !== null && !voteLevels.includes(level)) throw new Error('Invalid vote');
  const next = votes.filter(v => !(v.candidateId === candidateId && v.memberId === actor.memberId));
  return level === null ? next : [...next, { candidateId, memberId: actor.memberId, level }];
}
export function summarizeVotes(votes: readonly Vote[], candidateId: string, participants: readonly Voter[]) {
  const eligible = [...new Set(participants.filter(p => p.bound && p.canVote).map(p => p.memberId))].sort();
  const current = new Map(votes.filter(v => v.candidateId === candidateId && eligible.includes(v.memberId)).map(v => [v.memberId, v]));
  const counts: Record<VoteLevel, number> = { 3: 0, 2: 0, 0: 0, '-1': 0, '-3': 0 };
  let score = 0;
  for (const vote of current.values()) { counts[vote.level]++; score += vote.level; }
  return { counts, score, responded: current.size, eligible: eligible.length, nonResponders: eligible.filter(id => !current.has(id)) };
}
export function rankCandidates(candidateIds: readonly string[], votes: readonly Vote[], participants: readonly Voter[]) {
  const rows = [...new Set(candidateIds)].map(candidateId => ({ candidateId, ...summarizeVotes(votes, candidateId, participants) })).sort((a, b) => b.score - a.score || (a.candidateId < b.candidateId ? -1 : 1));
  return rows.map(row => ({ ...row, rank: 1 + rows.filter(other => other.score > row.score).length }));
}
