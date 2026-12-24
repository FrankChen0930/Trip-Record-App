# Phase 1 API authorization integration design

**DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA**

Spec §1, §2.1, §2.2, §6.3, §7. This document describes later integration of the pure `lib/authz` modules. Existing handlers and `lib/supabase/server.ts` have not been changed; their existing Origin checks and anon client do not establish authenticated trip authorization.

## Request boundary

Resolve the Supabase session from SSR cookies in a server-only adapter using the project's eventual approved SSR integration. Verify the current user with Supabase Auth; never merely decode an unverified cookie/JWT or trust a client session object. Forward/refresh cookies through supported server APIs and preserve secure cookie attributes. Resolve `auth.users.id` → unique member ID → current status/account suspension → memberships/participants → target trip/data owner/version. Google verification alone does not admit a member. Legacy Email Magic Link, if retained, uses the same admission check; the invitation acceptance contract currently requires Google as specified.

Use verified session and database records to build `AuthzContext` with server-injected `now`. `platformAccess` gates all provider-proxy use, including requests with no trip context. Routes with a trip target additionally check the specific action. For a general personal place search, use a dedicated platform-only resolver rather than inventing a trip/group relationship. Never trust a request's role, member ID, Origin/Referer, localStorage, browser visibility or user-supplied `confirmedInApp`. Keep Origin/CSRF checks as a separate layer. Parse inputs with small explicit validators (no added dependency), impose request size/rate limits, and reject unknown operation/field names.

Trip IDs in requests are lookup keys, not proof of access. Re-read current relations immediately before returning protected data, provider calls, signing, applying a transaction, export or retry; re-authorize historical idempotency results too. Resolve account-binding conflicts transactionally. Permission denials must not become empty arrays; use a stable denied/not-found response without leaking private existence. Treat provider/DB failures as retryable errors where appropriate. Log reason codes and necessary IDs, never email, tokens, ticket links or document contents.

## Existing seven routes (§2.1.4)

Methods/body fields below are repository evidence; proposed trip/context fields require later adapter changes. No provider calls are made in this work.

| Existing route | Current operation | Required authorization / later call | Validation and isolation |
|---|---|---|---|
| `POST /api/places/search` | `query`, optional `lat`, `lng` | Always `platformAccess`; target-trip planning search requires `canEditPlaces`; read-only shared place lookup uses `canReadTripField('places')` | Bounded nonempty query; finite latitude/longitude ranges; provider response minimal public objective facts; no cross-group private annotations |
| `POST /api/places/nearby` | `lat`, `lng`, `kind` | Same active platform gate; `canEditPlaces` if adding candidates, `canReadTripField('map')` for viewer map context | Validate coordinates and kind allowlist, bounded radius/results; no inferred other-trip locations |
| `POST /api/places/details` | `placeId` | Active platform member; if a stored trip place is requested, `canReadTripField('places')`; writes separately require `canEditPlaces` | Bounded provider ID; return objective allowlisted fields; never merge private notes/sources from other scopes |
| `POST /api/places/hours` | `placeId` | Same as details; cached shared objective hours require no private metadata exposure | Validate ID; record source/check time; provider failure must not silently mean closed/empty |
| `POST /api/places/import-list` | `url` | Active platform + owned personal collection, or explicit trip target with `canEditPlaces`; later shared import service rechecks at apply | Exact supported host/protocol, bound size/redirects; verify every resolved destination/redirect to prevent internal/private-network requests; external content is data, never an authority instruction |
| `POST /api/photos/presign` | `tripId`, `day`, `ext`, `withThumb` | Upload: `canUploadPhoto`; future private download: `canReadTripField('album')` or `canReadPrivateDoc` according to classification, with current object owner/target lookup | Server creates object key; validate MIME/file signature, extension/type/size and thumbnail bounds; never sign arbitrary keys; private bucket and short TTL; bind uploader/member/trip and original/thumbnail references |
| `DELETE /api/photos/object` | `key` | Resolve key to authoritative object/photo references, then `canRemovePhoto(uploaderMemberId, auditFlag)`; private docs require dedicated ownership/grant + deletion contract | Do not authorize by key prefix or trip existence alone. Verify every original/thumbnail/shared reference. Organizer deleting another's photo appends audit. Soft deletion/recovery and physical purge are separate authorized stages |

General map provider reads can be useful to an active admitted member outside a trip. Trip/candidate writes and import targets cannot use that exception to bypass lifecycle. Completed trips allow album/journal writes, not itinerary/place/shared-expense changes; archived shared content is read-only. Privilege changes and signing are rechecked even when cached provider facts are reusable. Rate limiting and per-file safety limits are distinct from storage quotas: the spec allows capacity warnings, not quota-based permission denial.

## Future server data layer

| Operation | Required policy / transaction contract |
|---|---|
| Trip list and detail | `canViewTripInList`, `canReadTripSummary`, explicit `canReadTripField` per response field; SQL typed summary/share projections; never `select *` for spectators |
| Group directory | Current group member or authorized group manager; expose nickname/avatar only. Co-trip directory is scoped independently; one-off participant never gets group roster |
| New group/admin appointment | `canCreateGroup`, `canAppointGroupAdmin`; server resolves Owner and appends audit; group admin cannot self-upgrade |
| New trip | `canCreateTripInGroup`; insert organizer as participant atomically; new visibility explicitly defaults `group_shared` with historic-sharing notice |
| Itinerary, places/candidates, shared expenses, votes, journal | `canEditItinerary`, `canEditPlaces`, `canEditSharedExpenses`, `canVote`, `canEditJournal`; enforce resource ownership and versions; unbound member cannot cast a vote |
| Participant/visibility/trip control | `canManageParticipants`, `canChangeVisibility`, `canDeleteOrReopenTrip`; organizer only, with explicit authorized maintenance exception for scoped human operations; preserve controls when archived |
| Completion and reopen | Compute local lifecycle; show checklist warnings; lock rows, expected-version CAS; `reopenTrip` reason/version record; persistent manual override prevents daily reset |
| Invite creation/preview/accept | `canInvite`, `createInvitation`, generic `previewInvitation`, `acceptInvitation`; validate token digest before selecting invitation; no preview seat usage; both group_trip relations in one transaction |
| Application status/approval/revoke | Applicant sees own status only; manager uses separate scoped projection. `canApproveApplication`, `approveApplication`, `batchApproveApplications`, `revokeInvitation`; locked revalidation plus CAS/unique receipt; per-item batch result |
| Bind legacy identity | `bindMember`; directed accepted email invitation or managed group/trip admin confirmation; unique account index, keep original ID/bindings on conflict; disable old claim paths |
| Private ticket/document | Dedicated owner/explicit-grant check + participant context through `canReadPrivateDoc`; no ordinary album/shared serializer fallback |
| Maintenance | Human Owner session service validates actual recent reauth and creates read-only session by default; check exact target/action/expiry per request, log enter/read/write/result/end/timeout and display banner/exit |
| Future MCP | Resolve Owner connection and current Owner-issued per-trip grant; `effectiveMcpPermission` on every read/preview/apply/retry; drop maintenance; require trusted APP confirmation for new official itinerary application; existing official item updates denied |
| CSV/Excel, batch, export, Realtime, offline cache | Same server policy + DB RLS/field projections; apply/retry check current rights. Namespace caches by account and target; clear subscriptions/cache on logout/switch/suspension/removal; never serve a cached private object after current denial |

This layer must not offer arbitrary table/SQL/role operations. Actor and target are server-resolved, and every transaction checks the expected version/old values before writing. The SQL draft intentionally denies direct authenticated writes until typed mutation services exist; do not loosen it to keep legacy browser CRUD working.

Maintenance sessions are never database-wide bypass tokens. `auditRequired` is a persistence obligation: authorized writes and their audit records commit together; reads/session enter/end/timeout record necessary metadata without contents. Services with privileged credentials must re-check normal policies explicitly and keep credentials server-only. A client-supplied audit flag is not proof that an audit entry was stored.

For signed media, check permissions before issuing each URL and before physical deletion. Private image tickets use document grants, not album rights. Validate original, cover, thumbnail, video and shared-object references separately; unknown references fail closed. Stop new links on revocation, retain documented existing-URL TTL behavior, and do not promise removal of already downloaded copies.

## Later phases and acceptance gaps

This worker delivers A02/A03/A04/A05/A06/A08/A10 and C02 permission contracts, plus A07/A11/A12 SQL/design subsets. Another integration phase must wire verified SSR cookies, server data access, transactional invitation/binding/lifecycle writers, profile projections, media signing, cache invalidation, Auth provider settings, actual PostgreSQL concurrent sessions, RLS/Storage/Realtime route tests, snapshot upgrade/restore and human/device workflows. Phase 3 connects the common import service; Phase 4 connects OAuth/MCP; Phase 5–6 validate offline/media/device behavior. None is claimed complete here.

Open prerequisites are schema/ownership/backup evidence and actual service integration, not unanswered product decisions. All design and tests remain offline and synthetic; no invitation was sent, no SQL was applied to an external database and no production setting changed.
