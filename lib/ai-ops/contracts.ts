/** Internal App contracts. No identity, channel, grant or confirmation comes from tool input. */
export const readOperations = ['list_trips', 'get_itinerary', 'list_candidates', 'get_vote_summary', 'list_drafts'] as const;
export type ReadOperation = typeof readOperations[number];
export const futureOperations = ['add_candidates', 'create_plan_draft', 'list_activity', 'undo_action'] as const;
export type FutureOperation = typeof futureOperations[number];
export interface PageInput { limit?: number; cursor?: string }
export type ReadInput =
 | ({ operation: 'list_trips' } & PageInput)
 | { operation: 'get_itinerary'; tripId: string; day?: number; date?: string; draft?: { id: string; name: string } }
 | ({ operation: 'list_drafts'; tripId: string } & PageInput)
 | ({ operation: 'list_candidates'; tripId: string } & PageInput)
 | ({ operation: 'get_vote_summary'; tripId: string } & PageInput);
export interface TripSummary { id: string; name: string; startDate: string; endDate: string | null; timezone: string | null; availableOperations: ReadOperation[] }
export interface Candidate { id: string; name: string; category: string }
export interface ItineraryStop { id: string; name: string; startTime: string | null; endTime: string | null; category: string }
export interface FixedStop { id: string; name: string; type: 'flight' | 'lodging'; startLocal: string; endLocal: string; startTimezone: string; endTimezone: string }
export interface VoteSummary { candidateId: string; counts: { '3': number; '2': number; '0': number; '-1': number; '-3': number }; score: number; validVoteCount: number; eligibleCount: number }
export interface Page<T> { items: T[]; nextCursor: string | null }
export interface ReadOutputs {
 list_trips: Page<TripSummary>;
 list_drafts: Page<{ id: string; name: string }>;
 get_itinerary: { tripId: string; date: string; day: number; timezone: string; plan: { kind: 'official' } | { kind: 'draft'; id: string; name: string }; timed: ItineraryStop[]; timeTbd: ItineraryStop[]; fixed: FixedStop[] };
 list_candidates: Page<Candidate>;
 get_vote_summary: Page<VoteSummary>;
}
export const errorCodes = ['AUTH_REQUIRED', 'INVALID_SESSION', 'MEMBER_REQUIRED', 'MCP_GRANT_REQUIRED', 'NOT_FOUND', 'FORBIDDEN', 'INVALID_INPUT', 'INVALID_ID', 'INVALID_CURSOR', 'DATE_OUT_OF_RANGE', 'DATA_UNAVAILABLE', 'AUTHORIZATION_UNAVAILABLE', 'WRITE_TOOLS_DISABLED'] as const;
export type ErrorCode = typeof errorCodes[number];
export type Result<T> = { ok: true; data: T } | { ok: false; error: { code: ErrorCode; status: number } };
/** Future contracts only. Runtime refuses all four operations. */
export interface WriteScope { tripId: string; expectedVersion: number; requestId: string; authorizationId: string }
export interface SpecifiedCandidate { clientRef: string; name: string; category: string }
export type FutureInput =
 | { operation: 'add_candidates'; scope: WriteScope; candidates: readonly SpecifiedCandidate[]; selectedRefs: readonly string[] }
 | { operation: 'create_plan_draft'; scope: WriteScope; name: string; active: false; placements: readonly { candidateRef: string; planRef: string; day: number }[] }
 | { operation: 'list_activity'; tripId: string; onlyOwnUndoableImportBatches: true }
 | { operation: 'undo_action'; scope: WriteScope; batchId: string; receiptId: string };
export interface FutureReceipt { id: string; requestId: string; batchId: string; tripId: string; version: number; createdIds: readonly string[]; protectedIds: readonly string[]; outcome: 'applied' | 'replayed' | 'protected' | 'noop' }
