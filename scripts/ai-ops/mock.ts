/** Offline synthetic fixture only. Never used by the App adapter. */
import { MemoryRepository } from '../../lib/server/repository.ts';
import type { Actor } from '../../lib/server/repository.ts';
import type { RequestContext } from '../../lib/server/context.ts';
import type { ReadPort, CandidateRow, ItemRow, PlanRow, VoteRow } from '../../lib/ai-ops/port.ts';
export const id = (n: number) => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const roles = ['organizer', 'member', 'summary', 'uninvited', 'revoked'] as const;
export type Role = typeof roles[number];
export function mockFixture() {
 const actors: Actor[] = roles.map((role, n) => ({
  account: { id: id(n + 1), email: `local-ai-${role}@example.test`, emailVerified: true, provider: 'email', suspended: false },
  member: { id: id(n + 11), accountId: id(n + 1), nickname: `合成${role}`, status: 'active', platformRole: 'member' },
  memberships: n < 3 ? [{ memberId: id(n + 11), groupId: id(70), role: 'member' }] : [],
 }));
 const trip = { id: id(80), name: '合成韓國行', groupId: id(70), organizerMemberId: id(11), visibility: 'limited' as const, lifecycle: 'planning' as const,
  lifecyclePersisted: true, startLocalDate: '2035-01-16', endLocalDate: '2035-01-20', startTimezone: 'Asia/Seoul', endTimezone: 'Asia/Seoul', version: 1, reopenRecords: [] };
 const participants = [11, 12].map(n => ({ tripId: trip.id, memberId: id(n), kind: 'group_member' as const }));
 const repository = new MemoryRepository(actors, [{ trip, participants }, { trip: { ...trip, id: id(81), name: '合成第二旅程', visibility: 'private' }, participants: [] }]);
 const privateFields = { note: 'PRIVATE_NOTE_SENTINEL', ticket_code: 'PRIVATE_TICKET_SENTINEL', raw_text: 'PRIVATE_SOURCE_SENTINEL', preferences: 'UNCONSENTED_SENTINEL', diary: 'PRIVATE_DIARY_SENTINEL' };
 const candidates = [91, 92, 93].map(n => ({ ...privateFields, id: id(n), trip_id: trip.id, title: ['合成景福宮', '合成市場', '合成咖啡'][n - 91], category: n === 93 ? 'cafe' : 'attraction' }));
 const plans = [{ id: id(100), trip_id: trip.id, name: '正式方案' }, { id: id(101), trip_id: trip.id, name: '雨天草案' }, { id: id(102), trip_id: id(81), name: '跨旅程草案' }];
 const items = [
  { id: id(110), trip_id: trip.id, plan_id: id(100), day: 2, location: '合成景福宮', start_time: '09:00:00', end_time: '11:00:00', item_type: 'activity', ...privateFields },
  { id: id(111), trip_id: trip.id, plan_id: id(100), day: 2, location: '合成市場', start_time: null, end_time: null, item_type: 'activity', ...privateFields },
  { id: id(112), trip_id: trip.id, plan_id: id(101), day: 2, location: '合成室內館', start_time: '10:00:00', end_time: null, item_type: 'activity', ...privateFields },
  { id: id(113), trip_id: trip.id, plan_id: null, day: 2, location: 'PRIVATE_TICKET_SENTINEL', start_time: null, end_time: null, item_type: 'ticket', ...privateFields },
 ];
 const votes = [
  { trip_id: trip.id, candidate_id: id(91), member_id: id(11), preference: 3 },
  { trip_id: trip.id, candidate_id: id(91), member_id: id(12), preference: 0 },
  { trip_id: trip.id, candidate_id: id(91), member_id: id(15), preference: -3 },
 ];
 class MockPort implements ReadPort {
  candidatesData: CandidateRow[] = candidates;
  itemsData: ItemRow[] = items;
  plansData: PlanRow[] = plans;
  votesData: VoteRow[] = votes;
  async summaries(after: string | null, count: number) { return repository.trips.map(r => ({ id: r.trip.id, name: r.trip.name, start_date: r.trip.startLocalDate, end_date: r.trip.endLocalDate })).filter(r => r.id === trip.id && (!after || r.id > after)).slice(0, count); }
  async candidates(tripId: string, after: string | null, count: number) { return structuredClone(this.candidatesData.filter(r => r.trip_id === tripId && (!after || r.id > after)).sort((a, b) => a.id.localeCompare(b.id)).slice(0, count)); }
  dayZeroData = false;
  async dayZero() { return this.dayZeroData; }
  async fixed() { return []; }
  async activePlan() { return id(100); }
  async plan(tripId: string, planId: string) { return structuredClone(this.plansData.find(r => r.trip_id === tripId && r.id === planId) ?? null); }
  async itinerary() { return structuredClone(this.itemsData); }
  async votes(tripId: string, ids: string[]) { return structuredClone(this.votesData.filter(r => r.trip_id === tripId && ids.includes(r.candidate_id))); }
  async eligible() { return repository.trips[0].participants.filter(p => repository.actors.some(a => a.member.id === p.memberId && a.member.status === 'active' && a.member.accountId === a.account.id)).map(p => p.memberId); }
 }
 const port = new MockPort();
 const context = (role: Role, channel: 'human' | 'mcp' = 'human'): RequestContext => {
  const a = actors[roles.indexOf(role)];
  if (!a) throw new Error('INVALID_ROLE');
  return { userId: a.account.id, memberId: a.member.id, repository, channel, now: () => '2035-01-10T12:00:00Z' };
 };
 return { repository, port, context, tripId: trip.id, draft: { id: id(101), name: '雨天草案' }, snapshot: () => JSON.stringify({ repository, port, privateFields }) };
}
