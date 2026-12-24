/** DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA. Declarative §1–2 matrix. */
export const MATRIX_ACTIONS = ['list', 'summary', 'published', 'expenses', 'itinerary', 'places', 'vote', 'upload', 'journal', 'remove_own', 'remove_others', 'participants', 'visibility', 'delete_reopen', 'doc_own', 'manage_group', 'create_group', 'appoint_admin', 'create_trip'] as const;
export type MatrixAction = typeof MATRIX_ACTIONS[number];
export type MatrixRule = 'deny' | 'participant' | 'spectator_summary' | 'spectator_shared' | 'organizer_audited' | 'organizer' | 'document_owner' | 'group_admin' | 'owner' | 'group_member';
export const MATRIX_RELATIONSHIPS = ['organizer', 'participant', 'cross_group', 'one_off', 'spectator', 'late_joiner', 'outsider', 'group_admin', 'owner', 'suspended', 'unbound', 'pending', 'anonymous'] as const;
export type MatrixRelationship = typeof MATRIX_RELATIONSHIPS[number];
const denied = Object.fromEntries(MATRIX_ACTIONS.map(a => [a, 'deny'])) as Record<MatrixAction, MatrixRule>;
const participant = { ...denied, list: 'participant', summary: 'participant', published: 'participant', expenses: 'participant', itinerary: 'participant', places: 'participant', vote: 'participant', upload: 'participant', journal: 'participant', remove_own: 'participant', doc_own: 'document_owner' } satisfies Record<MatrixAction, MatrixRule>;
const spectator = { ...denied, list: 'spectator_summary', summary: 'spectator_summary', published: 'spectator_shared', create_trip: 'group_member' } satisfies Record<MatrixAction, MatrixRule>;
export const PERMISSION_MATRIX: Readonly<Record<MatrixRelationship, Readonly<Record<MatrixAction, MatrixRule>>>> = {
  organizer: { ...participant, remove_others: 'organizer_audited', participants: 'organizer', visibility: 'organizer', delete_reopen: 'organizer', create_trip: 'group_member' },
  participant: { ...participant, create_trip: 'group_member' }, cross_group: participant, one_off: participant,
  spectator, late_joiner: spectator, outsider: denied, group_admin: { ...spectator, manage_group: 'group_admin' },
  owner: { ...denied, manage_group: 'owner', create_group: 'owner', appoint_admin: 'owner' },
  suspended: denied, unbound: denied, pending: denied, anonymous: denied,
};
export const MATRIX_LIFECYCLE_LOCKS = {
  planning: [], traveling: [], wrap_up: [],
  completed: ['itinerary', 'places', 'vote'],
  archived: ['itinerary', 'places', 'vote', 'upload', 'journal', 'remove_own', 'remove_others'],
} as const;
