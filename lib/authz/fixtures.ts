/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Synthetic data only (§1.2). */
import type { AuthzContext, Group, GroupMembership, Member, PlatformAccount, Trip, TripParticipant } from './types.ts';
export const NOW = '2027-01-10T12:00:00Z';
export const groups: Group[] = [{ id: 'demo-university', name: '大學示範群' }, { id: 'demo-research', name: '研究示範群' }];
export const members: Member[] = ['甲', '乙', '丙', '丁', '戊', '己', '庚', 'Owner', 'Admin', 'Suspended', 'Pending'].map((nickname, i) => ({ id: `demo-member-${i}`, nickname, accountId: `demo-account-${i}`, status: nickname === 'Suspended' ? 'suspended' : nickname === 'Pending' ? 'unbound' : 'active', platformRole: nickname === 'Owner' ? 'owner' : 'member' }));
export const accounts: PlatformAccount[] = members.map((m, i) => ({ id: m.accountId!, email: `demo-${i}@example.test`, emailVerified: true, provider: 'google', suspended: false }));
export const memberships: GroupMembership[] = [0, 1, 2, 6, 8].map(i => ({ groupId: groups[0].id, memberId: members[i].id, role: i === 8 ? 'admin' : 'member', ...(i === 8 ? { appointedByOwnerId: members[7].id } : {}) }));
memberships.push(...[3, 4].map(i => ({ groupId: groups[1].id, memberId: members[i].id, role: 'member' as const })));
export const sharedTrip: Trip = { id: 'demo-shared', groupId: groups[0].id, organizerMemberId: members[0].id, name: '示範韓國行', visibility: 'group_shared', lifecycle: 'planning', startLocalDate: '2027-01-15', endLocalDate: '2027-01-20', startTimezone: 'Asia/Seoul', endTimezone: 'Asia/Seoul', version: 1, reopenRecords: [] };
export const privateTrip: Trip = { ...sharedTrip, id: 'demo-private', visibility: 'private' };
export const limitedTrip: Trip = { ...sharedTrip, id: 'demo-limited', visibility: 'limited' };
export const participants: TripParticipant[] = [0, 1, 3, 5].map(i => ({ tripId: sharedTrip.id, memberId: members[i].id, kind: i === 3 ? 'cross_group' : i === 5 ? 'one_off' : 'group_member' }));
participants.push({ tripId: privateTrip.id, memberId: members[0].id, kind: 'group_member' }, { tripId: limitedTrip.id, memberId: members[0].id, kind: 'group_member' });
export function context(nickname?: string, trip: Trip = sharedTrip): AuthzContext {
  const member = members.find(m => m.nickname === nickname);
  return { account: accounts.find(a => a.id === member?.accountId), member, memberships, participants, trip, now: NOW, channel: 'human' };
}
