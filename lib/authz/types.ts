/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Domain contracts, not DB rows. */
export type Id = string;
export type MemberStatus = 'unbound' | 'active' | 'suspended' | 'archived';
export interface PlatformAccount { id: Id; email: string; emailVerified: boolean; provider: 'google' | 'email'; suspended: boolean }
export interface Member { id: Id; nickname: string; accountId?: Id; status: MemberStatus; platformRole: 'owner' | 'member' }
export interface Group { id: Id; name: string }
export interface GroupMembership { groupId: Id; memberId: Id; role: 'admin' | 'member'; appointedByOwnerId?: Id }
export type Visibility = 'private' | 'limited' | 'group_shared';
export const DEFAULT_VISIBILITY: Visibility = 'group_shared';
export type Lifecycle = 'planning' | 'traveling' | 'wrap_up' | 'completed' | 'archived';
export interface ReopenRecord { reason: string; at: string; byMemberId: Id; version: number }
export interface Trip {
  id: Id; groupId: Id; organizerMemberId: Id; name: string; visibility: Visibility; lifecycle: Lifecycle;
  lifecyclePersisted?: boolean;
  /** Reviewed hotfix compatibility only. Never infer a participant from this flag. */
  legacyGroupEdit?: boolean;
  legacySnapshotMemberIds?: readonly Id[];
  startLocalDate: string; endLocalDate: string; startTimezone: string; endTimezone: string;
  manualLifecycle?: 'completed' | 'archived' | 'wrap_up'; version: number; reopenRecords: readonly ReopenRecord[];
}
export interface TripParticipant { tripId: Id; memberId: Id; kind: 'group_member' | 'cross_group' | 'one_off' | 'unbound' }
export type InviteTarget = { type: 'group'; groupId: Id } | { type: 'group_trip'; groupId: Id; tripId: Id } | { type: 'trip'; groupId: Id; tripId: Id };
export type InviteMode = 'quick' | 'review' | 'email_bound';
export interface Invitation {
  id: Id; name: string; target: InviteTarget; mode: InviteMode; tokenHash: string; createdByMemberId: Id;
  expiresAt: string; maxUses: number; usedCount: number; version: number; revokedAt?: string; note: string; boundEmail?: string; existingAccountId?: Id; bindingMemberId?: Id; confirmPrivilegedBinding?: boolean;
}
export type ApplicationStatus = 'pending' | 'approved' | 'rejected' | 'expired' | 'withdrawn';
export interface InviteApplication { id: Id; invitationId: Id; accountId: Id; memberId: Id; status: ApplicationStatus; createdAt: string }
export const ACTIONS = ['view_list', 'read_summary', 'read_field', 'edit_itinerary', 'edit_places', 'edit_expenses', 'vote', 'upload_photo', 'remove_photo', 'edit_journal', 'ai_add', 'manage_participants', 'change_visibility', 'delete_reopen', 'read_private_doc'] as const;
export type TripAction = typeof ACTIONS[number];
export interface MaintenanceSession {
  id: Id; ownerAccountId: Id; reason: string; target: { type: 'trip'; id: Id };
  scope: readonly TripAction[]; readOnly: boolean; writeGrants: readonly TripAction[];
  reauthenticatedAt: string; createdAt: string; expiresAt: string; endedAt?: string;
}
export interface McpGrant { id: Id; createdByOwnerId: Id; accountId: Id; tripId: Id; scopes: readonly McpScope[]; revokedAt?: string; expiresAt?: string }
export type McpScope = 'read_summary' | 'read_planning' | 'read_votes' | 'add_draft' | 'preview_import' | 'apply_import';
export interface AuthzContext {
  account?: PlatformAccount; member?: Member; memberships: readonly GroupMembership[]; participants: readonly TripParticipant[];
  trip: Trip; now: string; channel?: 'human' | 'mcp'; maintenance?: MaintenanceSession;
}
export interface PrivateDocument { tripId: Id; ownerMemberId: Id; grantedMemberIds: readonly Id[] }
