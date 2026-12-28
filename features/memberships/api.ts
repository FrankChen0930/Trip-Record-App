import type { MemberStatus, Visibility, TripParticipant } from '../../lib/authz/types.ts';
import { defaultMembershipClient, membershipRpc, type MembershipRpcClient } from '../invitations/errors.ts';
export type TripRole = 'organizer' | 'participant' | 'spectator' | 'none';
export interface TripSummary { id: string; name: string | null; cover_url: null; start_date: string | null; end_date: string | null }
export interface SharedItinerary { id: string; day: number | null; startTime: string | null; endTime: string | null; location: string | null; lat: number | null; lng: number | null }
export interface SharedPlace { id: string; title: string; lat: number | null; lng: number | null }
export interface SharedAlbumItem { id: string; day: number | null }
export interface SharedContent { itinerary: SharedItinerary[]; places: SharedPlace[]; album: SharedAlbumItem[] }
export interface CurrentMembership { id: string; nickname: string | null; status: MemberStatus; platformRole: 'owner' | 'member'; groups: { groupId: string; role: 'admin' | 'member' }[] }
export interface ParticipantProfile { member_id: string; nickname: string | null; kind: TripParticipant['kind'] }
export interface AuditEntry { id: string; actor_member_id: string | null; action: string; target_type: string; target_id: string | null; metadata: Record<string, unknown>; created_at: string }
export function createMembershipsApi(client: MembershipRpcClient) {
  return {
    current: () => membershipRpc<CurrentMembership | null>(client, 'app_current_membership'),
    participants: (tripId: string) => membershipRpc<ParticipantProfile[]>(client, 'app_list_trip_participants', { p_trip: tripId }),
    audit: (limit = 50) => membershipRpc<AuditEntry[]>(client, 'app_list_audit_logs', { p_limit: limit }),
    tripRole: (tripId: string) => membershipRpc<TripRole>(client, 'app_trip_role', { p_trip: tripId }),
    tripAccess: async (tripId: string) => {
      const [role, facts] = await Promise.all([
        membershipRpc<TripRole>(client, 'app_trip_role', { p_trip: tripId }),
        membershipRpc<{ legacyGroupEdit?: boolean } | null>(client, 'app_trip_authorization_facts', { p_trip: tripId }),
      ]);
      return { role, legacyEditor: facts?.legacyGroupEdit === true };
    },
    companions: async (tripId: string) => {
      const facts = await membershipRpc<{ legacyGroupEdit?: boolean } | null>(client, 'app_trip_authorization_facts', { p_trip: tripId });
      return facts?.legacyGroupEdit === true
        ? membershipRpc<Pick<ParticipantProfile, 'member_id' | 'nickname'>[]>(client, 'app_list_trip_companions', { p_trip: tripId })
        : membershipRpc<ParticipantProfile[]>(client, 'app_list_trip_participants', { p_trip: tripId });
    },
    summaries: () => membershipRpc<TripSummary[]>(client, 'app_trip_summaries'),
    sharedContent: (tripId: string) => membershipRpc<SharedContent | null>(client, 'app_trip_shared_content', { p_trip: tripId }),
    setLegacyGroupEdit: (tripId: string, enabled: boolean) => membershipRpc<null>(client, 'app_set_legacy_group_edit', { p_trip: tripId, p_enabled: enabled }),
    setVisibility: (tripId: string, visibility: Visibility, expectedVersion: number) => membershipRpc<null>(client, 'app_set_trip_visibility', { p_trip: tripId, p_visibility: visibility, p_expected_version: expectedVersion }),
    setGroupAdmin: (groupId: string, memberId: string, admin: boolean) => membershipRpc<null>(client, 'app_set_group_admin', { p_group: groupId, p_member: memberId, p_admin: admin }),
    setMemberStatus: (memberId: string, status: MemberStatus) => membershipRpc<null>(client, 'app_set_member_status', { p_member: memberId, p_status: status }),
    removeGroupMember: (groupId: string, memberId: string) => membershipRpc<{ remainingTripIds: string[]; hint: string }>(client, 'app_remove_group_member', { p_group: groupId, p_member: memberId }),
    addParticipant: (tripId: string, memberId: string) => membershipRpc<null>(client, 'app_add_trip_participant', { p_trip: tripId, p_member: memberId }),
    removeParticipant: (tripId: string, memberId: string) => membershipRpc<null>(client, 'app_remove_trip_participant', { p_trip: tripId, p_member: memberId }),
    publish: (tripId: string, kind: 'itinerary' | 'place' | 'album', id: string, shared: boolean) => membershipRpc<null>(client, 'app_publish_trip_item', { p_trip: tripId, p_kind: kind, p_id: id, p_shared: shared }),
  };
}
export const membershipsApi = createMembershipsApi(defaultMembershipClient);
