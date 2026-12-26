import { summarizeVotes, type VoteLevel } from '../../lib/domain/voting.ts';
export const candidateCategories = {
 spot: '景點', attraction: '景點', restaurant: '餐廳', cafe: '咖啡與甜點', shopping: '購物', accommodation: '住宿',
 entertainment: '娛樂', nightlife: '夜生活', transport: '交通', amenity: '生活機能', medical: '緊急醫療', other: '其他',
} as const;
export const intentions = { discuss: '待討論', want: '想去', must: '必去', backup: '備案', rejected: '不考慮' } as const;
export const preferences = [{ value: 3, label: '必去' }, { value: 2, label: '想去' }, { value: 0, label: '都可以' }, { value: -1, label: '沒興趣' }, { value: -3, label: '不希望安排' }] as const;
export interface Vote { candidate_id: string; member_id: string; preference: number }
export interface Placement { id: string; candidate_id?: string | null; plan_id?: string | null; day: number }
export function voteTally(votes: Vote[], candidateId: string, eligible: string[]) {
 const summary = summarizeVotes(votes.map(v => ({candidateId:v.candidate_id,memberId:v.member_id,level:v.preference as VoteLevel})), candidateId, eligible.map(memberId=>({memberId,bound:true,canVote:true})));
 return { counts: preferences.map(p=>summary.counts[p.value]), replied:summary.responded, total:summary.eligible, missing:summary.nonResponders, score:summary.score };
}
export function placementCount(items: Placement[], candidateId: string, planId: string | null) {
 return items.filter(i => i.candidate_id === candidateId && i.plan_id === planId).length;
}
export function planComparison(items: Placement[], planId: string, candidates: { id: string; price?: number | null }[]) {
 const selected = items.filter(i => i.plan_id === planId);
 const prices = selected.map(i => candidates.find(c => c.id === i.candidate_id)?.price);
 return { days: new Set(selected.map(i => i.day)).size, count: selected.length, cost: !prices.length || prices.some(p => p == null) ? null : prices.reduce<number>((a,b)=>a+Number(b),0) };
}

export type CandidateCategory = keyof typeof candidateCategories;
