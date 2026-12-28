import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthzContext, GroupMembership, Member, PlatformAccount, Trip, TripParticipant } from '../authz/types.ts';
import { ServerDataError } from './errors.ts';
export interface Actor { account: PlatformAccount; member: Member; memberships: readonly GroupMembership[] }
export interface ResourceFacts { id: string; kind: 'photo' | 'expense' | 'document'; tripId: string; ownerMemberId: string; grantedMemberIds?: readonly string[] }
export interface TripFacts { trip: Trip; participants: readonly TripParticipant[] }
/** Ports receive verified identities only. Implementations must reload current facts on each call. */
export interface Repository {
  actor(userId: string, memberId: string): Promise<Actor | null>;
  trip(actor: Actor, tripId: string): Promise<TripFacts | null>;
  resource(actor: Actor, kind: ResourceFacts['kind'], id: string): Promise<ResourceFacts | null>;
}
function checked<T>({ data, error }: { data: T; error: unknown }): T {
  if (error) throw new ServerDataError('AUTHORIZATION_UNAVAILABLE', 503);
  return data;
}
/** Caller JWT client only. DRAFT projections depend on the reviewed Phase1 migration. */
export class SupabaseRepository implements Repository {
  private readonly client: SupabaseClient;
  constructor(client: SupabaseClient) { this.client = client; }
  async actor(userId: string, memberId: string): Promise<Actor | null> {
    const m = checked(await this.client.rpc('app_current_membership')) as {
      id: string; nickname: string | null; status: Member['status']; platformRole: Member['platformRole'];
      groups: { groupId: string; role: 'admin' | 'member' }[];
    } | null;
    if (!m || m.id !== memberId || m.status !== 'active') return null;
    return {
      // Active binding is resolved by the server-verified JWT + current-membership RPC, never request fields.
      account: { id: userId, email: '', emailVerified: true, provider: 'google', suspended: false },
      member: { id: m.id, nickname: m.nickname ?? '', status: m.status, platformRole: m.platformRole, accountId: userId },
      memberships: m.groups.map(g => ({ ...g, memberId, ...(g.role === 'admin' ? { appointedByOwnerId: 'database-owner-appointment' } : {}) })),
    };
  }
  async resource(_actor: Actor, _kind: ResourceFacts['kind'], _id: string): Promise<ResourceFacts | null> {
    void _actor; void _kind; void _id;
    if (_kind === 'expense') {
      const row = checked(await this.client.from('trip_expenses').select('id,trip_id,created_by').eq('id', _id).maybeSingle()) as { id: string; trip_id: string; created_by: string | null } | null;
      // Historical authors are unknown. Never infer ownership from text payer/participants.
      return row?.created_by ? { id: row.id, tripId: row.trip_id, kind: 'expense', ownerMemberId: row.created_by } : null;
    }
    // Media uploader/document grants remain unverified; never trust request ownership.
    return null;
  }

  async trip(actor: Actor, tripId: string): Promise<TripFacts | null> {
    const t = checked(await this.client.rpc('app_trip_authorization_facts', { p_trip: tripId })) as {
      id: string; groupId: string; organizerMemberId: string | null; visibility: Trip['visibility']; participants: TripParticipant[];
      legacyGroupEdit?: boolean; legacySnapshotMemberIds?: string[];
      lifecycle?: 'planning' | 'ongoing' | 'wrap_up' | 'completed' | 'archived'; manualLifecycle?: 'planning' | 'ongoing' | 'wrap_up' | 'completed' | 'archived' | null; version?: number; startLocalDate?: string; endLocalDate?: string; startTimezone?: string; endTimezone?: string;
    } | null;
    if (!t || !t.groupId) return null;
    return { trip: {
      id: t.id, name: '', groupId: t.groupId, organizerMemberId: t.organizerMemberId ?? '', visibility: t.visibility,
      legacyGroupEdit: t.legacyGroupEdit === true,
      legacySnapshotMemberIds: (t.legacySnapshotMemberIds ?? []).filter(id => id === actor.member.id),
      // Missing/unrecognized state stays locked; SQL and server share the persisted four-state model.
      lifecycle: persistedLifecycle(t.manualLifecycle ?? t.lifecycle),
      lifecyclePersisted: true,
      startLocalDate: t.startLocalDate ?? '', endLocalDate: t.endLocalDate ?? '',
      startTimezone: t.startTimezone??'UTC', endTimezone: t.endTimezone??'UTC', version: t.version ?? 0, reopenRecords: [],
    }, participants: t.participants.filter(p => p.memberId === actor.member.id && p.tripId === tripId) };

  }
}
/** Synthetic in-memory port. Clone on read so tests cannot accidentally mutate trusted facts. */
export class MemoryRepository implements Repository {
  actors: Actor[];
  trips: TripFacts[];
  resources: ResourceFacts[] = [];
  constructor(actors: Actor[], trips: TripFacts[]) { this.actors = structuredClone(actors); this.trips = structuredClone(trips); }
  async resource(_actor: Actor, kind: ResourceFacts['kind'], id: string) { return structuredClone(this.resources.find(r => r.id === id && r.kind === kind) ?? null); }
  async actor(userId: string, memberId: string) { return structuredClone(this.actors.find(a => a.account.id === userId && a.member.id === memberId) ?? null); }
  async trip(_actor: Actor, tripId: string) { return structuredClone(this.trips.find(t => t.trip.id === tripId) ?? null); }
}
export type TrustedFacts = Pick<AuthzContext, 'account' | 'member' | 'memberships' | 'participants' | 'trip'>;

function persistedLifecycle(value: unknown): Trip['lifecycle'] {
  return value === 'planning' ? 'planning' : value === 'ongoing' ? 'traveling' : value === 'wrap_up' ? 'wrap_up' : value === 'completed' ? 'completed' : 'archived';
}
