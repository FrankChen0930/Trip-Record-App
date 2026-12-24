# Phase 1 permission model

**DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA**

Scope: offline contracts and executable policy, spec v1.0 §1, §2, §6.3, §7 and §10 A02–A12 / C02 subset. These modules are not wired into product routes, browser CRUD, Supabase Auth, Storage, Realtime or R2. Passing tests do not establish production isolation or complete A07/A11/A12.

`lib/authz/types.ts` models stable member IDs separately from verified accounts, group membership and trip participation. Pending is an application status, not a member status. An existing active member requesting a second group keeps their other rights. Unbound members participate in accounting without login. `platformRole` is independent of legacy `trip_members.role`; nobody infers Owner from legacy admin.

All inputs are trusted server snapshots, loaded for the authenticated account in the same operation. Never build these inputs from request roles, member IDs, localStorage, nickname or Origin. Missing account, missing member, mismatched binding, suspended account and non-active member fail closed. Tables and code do not convert Google verification alone into platform eligibility.

## Relationship matrix (§1.1–1.2)

A check means permitted subject to current account status, field permissions and lifecycle. The executable matrix is `lib/authz/permission-matrix.ts`; the exhaustive matrix test runs every relationship × visibility × lifecycle × action. Capabilities combine: an Owner who is independently a participant gets participant rights; group admin alone supplies no trip privilege.

| Relationship | Trip list / summary | Published itinerary, places, map, album | Expenses | Edit itinerary/places, vote | Own photos, journal | Remove another photo | Manage participants / visibility / delete / reopen |
|---|---|---|---|---|---|---|---|
| Organizer 甲 | Yes | Yes | Yes | Yes | Yes | Yes + audit | Yes |
| Participant 乙 | Yes | Yes | Yes | Yes | Yes | No | No |
| Cross-group participant 丁 | Yes | Yes | Yes | Yes | Yes | No | No |
| One-off participant 己 | Yes | Yes | Yes | Yes | Yes | No | No |
| Same-group spectator 丙 | Limited/shared only | Shared only | No | No | No | No | No |
| Later group joiner 庚 | Limited/shared, including history | Shared only | No | No | No | No | No |
| Other-group outsider 戊 | No | No | No | No | No | No | No |
| Group admin, not participant | Same as spectator | Same as spectator | No | No | No | No | No |
| Owner, no relationship | No | No | No | No | No | No | No |
| Suspended / unbound / pending-only / anonymous | No | No | No | No | No | No | No |

| Platform/group capability | Owner | Owner-appointed admin | Ordinary group member | One-off / outsider |
|---|---|---|---|---|
| Create / dissolve group; appoint admins | Yes | No | No | No |
| Manage group, invite new platform user, approve/revoke invitation | Yes | Own group and its trips | No | No |
| Create trip in group | Only if currently a group member | Own group | Own group | No |
| Invite one specific existing active account to trip | As admin or organizer | Own group | Organizer only | Organizer only |
| Read own private document / explicitly granted document | Participation + document grant | Participation + document grant | Participation + document grant | Participation + document grant |

The document row applies to all roles: being organizer is not a grant. Group spectators cannot open private documents, even if a stale document grant remains. A valid human maintenance session can authorize its specifically scoped document read, with audit. Ordinary directory APIs must expose only nickname/avatar to current co-group/co-trip members, not raw member rows or emails. SQL deliberately denies raw `trip_members` reads until that projection exists.

Leaving a group removes derived list/summary/album access immediately; it never deletes an independent participant relation or historical expenses. Removing a participant requires a separate operation. One-off rights survive completion unless explicitly revoked. The historical fixture includes 庚 as a current, later joiner; a query does not compare join date to trip date.

## Fields and lifecycle (§1.2, §2.3)

| View | Explicit allowlist |
|---|---|
| Limited spectator | `name`, `cover`, `dates` |
| Group-shared spectator | Above + `published_itinerary`, `places`, `map`, `album` |
| Participant ordinary fields | Above + `itinerary`, `shared_notes`, `drafts`, `expenses`, `vote_summary` |
| Private fields | Dedicated document ownership/grant check; never returned by generic field accessor |

Unknown fields fail closed for everyone. Booking codes, ticket URLs, seats, private notes, documents and unpublished drafts cannot enter the shared projection. Participant expenses are shared accounting; private expense details need a separate future field contract. `places`, `album`, `map` and `published_itinerary` mean sanitized projections, not arbitrary raw row JSON. A field-level decision cannot sanitize embedded objects. Tickets/images must not be classified as ordinary album content.

| Lifecycle | Itinerary / places / shared expenses | Vote | Photos / journal | AI additions |
|---|---|---|---|---|
| Planning / traveling | Participant writes | Participant | Participant | Subject to MCP scope |
| Wrap-up | Participant writes | Participant | Participant | Disabled by default |
| Completed | Locked | Locked | Participant writes | Locked |
| Archived | Locked | Locked | Read-only | Locked |

Participant removal, visibility tightening and reopening remain available to organizer in completed/archived states. They are control operations, not shared content edits. Photo removal by organizer on behalf of another uploader requires an explicit audit flag and returns `auditRequired`; the adapter must actually append the audit entry atomically. Unknown uploader is treated as another person's photo.

`computeLifecycle(trip, now)` uses start date in the first destination timezone and the end date in the last destination timezone, including DST. End day is included. Manual completed/archived/wrap_up is sticky; reopened wrap-up cannot be reset by daily recompute. `reopenTrip` checks organizer, participant, active account, human channel, nonempty reason and expected version, then returns a new version plus reopen record. Completion warnings accept unsettled-expense, unconfirmed-visit and pending-upload flags. Persist returned versions with CAS; this library never writes them.

## Invitation and binding transaction (§1.3)

Three targets × quick/review/email-bound are supported. `group_trip` returns one combined change-set; a consumer must never split it. Newcomer invitations require Owner/group admin. Organizers may create a trip-only invitation naming one already admitted account (`existingAccountId`); accepting it requires that same active, bound account and cannot establish new platform eligibility. Review approvals still require Owner/corresponding group admin.

Preview returns only generic availability and mode, without digest, target data, note, email or seat consumption. Quick acceptance requires verified Google identity and explicit consent; review returns pending application without relations/count; email-bound additionally requires exact normalized verified email and one seat. Expired applications return `expired` and the UI should offer a replacement invitation. Rejected, withdrawn and expired are explicit terminal application transitions; a new application may subsequently be created under a valid invitation.

Before success, recheck current target existence and trip/group match, expiry, revocation, identity, capacity, current approver and target authority. Count only newly acquired qualification, including first account activation of a legacy unbound member whose group/trip relations already exist. An already active/bound member with complete relations, or a committed receipt, returns `already_joined` without writes, including at full capacity. Receipts do not reinstate independently revoked relations. Revoked/expired links remain invalid even for repeats. Review approval can mark a current pending application approved without reserving another seat if the user already has the relations.

Transaction order: lock invitation → re-read actor/subject/target/application → check idempotency → reserve using expected `usedCount` and `version`, non-revoked state and expiry → create both required relations, account/member binding if applicable, receipt and approved application → append audit → commit. Any error rolls everything back. CAS failure requires fresh state/re-authorization, not a blind retry. `batchApproveApplications` simulates sequential local reservations and returns per-item results; the DB transaction result remains authoritative. It does not promise an all-or-nothing batch.

Token generation uses 32 random bytes from `crypto.getRandomValues`; tests inject the RNG. SHA-256 uses Web Crypto. Only the digest enters `Invitation`/SQL. Send raw tokens once to the intended caller; never log them, embed them in analytics, or redirect externally. This library does not send invitations.

Fresh member creation is distinct from binding a legacy member. The server resolves/allocates the subject ID; the supplied `JoinState.members` is the complete current binding-conflict snapshot. Existing unbound IDs can be claimed only through an accepted email-bound invitation that explicitly names that `bindingMemberId` or authorized admin confirmation. `bindMember` preserves the ID and all external history; any account/member conflict preserves the original binding. Admin confirmation is limited to the managed group or its current trip; Owner can confirm an ungrouped legacy identity. A transaction must enforce the account unique constraint as well. PIN, nickname claim and local identity switch return `disabled`.

## Maintenance and MCP (§2.2, §6.3)

Only an active human Owner may create a maintenance session, after verified reauthentication, nonempty reason, selected exact trip, action scope and explicit future expiry. `createMaintenanceSession` defaults to read-only and no writes. Reauthentication evidence is supplied by the trusted session service, never by a client timestamp. Reads return audit-required; writes require `readOnly=false`, a matching scope and individual action grant. Expired, ended, wrong-account/target/scope, missing reason or stale reauthentication sessions supply no override. Lifecycle locks remain enforced. UI banner/exit and immutable event persistence remain integration work.

First MCP connections are Owner-only. A grant is created by the same currently authorized Owner for one trip/account; issuer IDs are resolved from current trusted Owner records. MCP gets normal user permission ∩ grant trip/account/scopes ∩ tool field allowlist ∩ current visibility ∩ lifecycle. Maintenance is always discarded, including preview, apply and retry. A grant never creates participation.

Planning tools cannot read private documents, tickets, booking codes, expenses, albums or friend profiles. Read-summary cannot widen itself to itinerary; vote scope cannot become planning scope. Safe draft addition is distinct from official itinerary application. Application requires an APP confirmation token resolved to `confirmedInApp` by the trusted service; existing official items remain denied in the first version. A boolean from the request is not evidence. Preference/history consent is independent and intentionally absent from trip grants. Forbidden administrative/delete/payment/visit tools are not represented by `McpScope`.

## Reason codes

All public decision functions return `{allow, reason}` (with optional `auditRequired`). Codes are the `REASONS as const` union:

| Code | Meaning |
|---|---|
| `allowed` | Ordinary relationship and action allowed |
| `unauthenticated`, `platform_inactive` | No session, no admitted member, mismatched binding, inactive member or suspended account |
| `not_related`, `participant_required`, `organizer_required` | Missing current group/trip/organizer relation |
| `field_private`, `document_grant_required` | Field absent from allowlist or document owner/grant unavailable |
| `group_admin_required`, `owner_required`, `group_member_required` | Missing the specific administrative/group relationship |
| `lifecycle_locked` | Current trip state prohibits the write |
| `audit_required` | On-behalf photo removal was not explicitly marked for auditing |
| `maintenance_read`, `maintenance_write` | Scoped maintenance allowed; audit is mandatory |
| `mcp_denied`, `grant_denied`, `confirmation_required` | Tool/field forbidden, grant invalid, or official apply lacks confirmed APP consent |

Invitation errors: `invalid_input`, `admin_grant_forbidden`, `authority_denied`, `target_invalid`, `expired`, `revoked`, `full`, `identity_required`, `explicit_accept_required`, `wrong_email`, `inactive`, `application_not_pending`, `application_mismatch`. Binding returns `bound`, `binding_conflict`, `identity_invalid`, `proof_required`; legacy claims return `disabled`. External responses must not expose private trip existence through detailed reasons; return a generic 403/404 while retaining a safe internal reason code.

## Decision record

| Spec reference | Suggested/default or ambiguity | Adopted decision |
|---|---|---|
| §1.2 | New trip sharing | `group_shared` for new domain trips; unresolved historical DB rows stay private |
| §1.3 | Default mode / duration / seats | Review / 7 days / 10 successful qualifications; email-bound is one seat |
| §1.3 | Successful-use counting | Preview/pending/duplicate joins consume no seat; CAS + unique receipt |
| §1.3 | Expired application | Refuse acceptance/approval and offer reissue; explicit `expired` transition |
| §1.3 | Pending storage | Application only; never demote an existing active member |
| §2.2 | Maintenance read-only | Factory defaults true; writes individually granted; five-minute reauth freshness chosen as conservative implementation detail; explicit expiry required |
| §2.2 | Capacity warning suggestions | Future UI defaults 70%, 85%, 95%, Owner-adjustable; no upload quota in policy |
| §2.3 | Wrap-up AI additions | Disabled by default |
| §2.3 | Voting after completion | Locked as a planning write; photos/journals remain writable |
| §7.2 | Ambiguous legacy data | Quarantine/private; no speculative participant, timezone, nickname or ownership mapping |
| §6.5 | Recovery retention | Adopt suggested 30 days for later trash/media service; no physical deletion in this worker |
| §6.3 | First MCP connection | Owner only; same Owner issues grant; maintenance never inherited |

No product decision needs to be re-asked. Production reconciliation, verified backup/restore, actual identity/organizer mapping and service integration require later evidence, not a change to these product defaults.

## Verification boundary

Tests use synthetic `example.test` emails/demo IDs/fictional names. New tests prefix A02/A03/A04/A05/A06/A07/A08/A10/A11/A12/C02 as appropriate. Matrix checks 13 relationships × 3 visibilities × 5 lifecycles × 19 actions (3,705 decisions). PGlite loads the inferred baseline and draft into memory, checking SQL syntax, RLS, private projections, pending statuses, reservation CAS and deferred atomicity. It is not Supabase Auth/Storage, a concurrent PostgreSQL connection test, or production reconciliation.

The required default-isolation Node command in this host reports file-level successes only; supplemental `--test-isolation=none` is necessary to execute/report individual assertions reliably. Keep both command results in the handoff; file counts alone are insufficient evidence. Existing Node typeless-package warnings are informational. `tsconfig.check.json` excludes test files and does not enable TS extension imports: runtime `.ts` imports use narrow, documented `@ts-expect-error TS5097`; type-only imports require no suppression. ESLint still checks every new TypeScript file.

## Recorded command results (2026-12-24)

Worktree `wt/phase1-b3`, starting HEAD `6b55011e6993598ec79360986da99eadc6485eb4`. No commit/push/merge. No existing product code, package/configuration or E2E files changed. No network or real `.env*` access. npm's offline mode was explicitly enabled for npx invocations.

| Exact command | Observed result |
|---|---|
| `node --experimental-strip-types --test "lib/**/*.test.ts"` | Exit 0; 8 file-level passes, 0 failures/skips; this host does not report individual assertions in default process isolation |
| `node --experimental-strip-types --test --test-isolation=none "lib/**/*.test.ts"` | Exit 0; **270 tests, 270 pass, 0 fail, 0 skipped**; 263 new authz tests plus 7 existing lib tests |
| `npm_config_offline=true npx tsc --noEmit -p tsconfig.check.json` | Exit 0, no diagnostics |
| `npm_config_offline=true npx eslint lib/authz/*.ts` | Exit 0, no diagnostics; all 13 new TypeScript files |

The 263 new cases include 195 matrix scenarios (3,705 action decisions) and seven in-memory SQL cases. They cover A02/A03/A04/A05/A06/A08/A10 and C02 intersection contracts, plus A07/A11/A12 design/SQL subsets. The supplemental runner is required evidence, not a replacement for the requested command. Test logs are temporary local artifacts at `/tmp/phase1-b3-required-final.log` and `/tmp/phase1-b3-assertions-final.log`. No fixture/dump contains real member data.

## Review R2 disposition — 2026-12-25

Offline implementation-worker corrections for `REVIEW_R2_AUTHZ.md`, branch `feat/korea-upgrade-phase-1`. No commit, network, real `.env*`, product integration, production migration or deployment. SQL remains a draft tested only against the inferred baseline in memory. Each primary regression was run against the old implementation and failed before the fix (unit evidence `/tmp/r2-red-unit.log`, SQL evidence `/tmp/r2-red-sql.log`). Supplemental cases also cover current authorization and writer-reported outcomes.

| Finding | Disposition and regression test names |
|---|---|
| H1 | **Fixed, draft SQL.** `R2-H1 legacy PUBLIC and column grants plus anon policy cannot read members or elevate roles`; `R2-H1 inherited client grants abort with an actionable grant report`. Explicit table/column/owned-sequence ACL revocation for PUBLIC, anon and authenticated; restrictive anon ALL fence on all 25 tables. Unexpected anon/PUBLIC permissive policies abort with table/policy names; inherited residual client grants abort with object/role/privilege identifiers. No existing policy is silently dropped. Test removes its specifically named synthetic policy only after verifying rejection, then tests ACL revocation and the fence against a later permissive policy/grant. |
| H2 | **Fixed, draft SQL.** `R2-H2 deleted memo author and ambiguous legacy NULL never become shared`. Independent visibility defaults to private for every legacy/new row. SET NULL author deletion no longer changes visibility. Existing NULL is **not** assumed to mean originally shared: it may be an orphaned private memo. Only an independently reviewed creation/history mapping proving original shared creation may promote such a row; no such mapping is available or applied here. This conservative backfill can hide formerly shared legacy memos until reviewed. |
| H3 | **Fixed, planner contract.** `R2-H3 every list and nested plan/member target must belong to the authorized scope`; `R2-H3 preview binds resolved lists and replay rechecks current nested authorization`. Trusted permission scopes resolve list_ids, plan_id, participants and member_id against the exact trip/group/personal target; unauthorized items are rejected with reasons and no operations. Batch-local place_ref/item_ref must have validated dependencies; map_ids are objective public-place identities. Resolved targets bind preview; apply and replay recheck current resolution. Writer must load this snapshot inside its transaction. |
| M1 | **Fixed, receipt/planner contract.** `R2-M1 preview receipt does not block confirmed apply`; `R2-M1 committed partial receipt retries only retryable failed items and preserves successes`; `R2-M1 actual writer failures retry without duplicating committed successes or terminal failures`. Separate preview/planned/committed stages. Only actual writer outcomes passed to `commitImportReceipt` produce a committed receipt. Keep successful target IDs/results and terminal outcomes; retry only failed retryable rows; changed content under the same request ID conflicts. Replayed receipts remain committed. Additional regressions: `R2-M1 committed receipt takes precedence over older preview and planning history` and `R2-M1 mixed committed receipt still permits confirmed pending rows without replaying successes`. History is supplied oldest-to-newest; the latest committed receipt takes precedence over preview/planning records. Mixed-mode pending rows can be applied with a matching confirmed preview while committed successes remain unchanged. Actual database uniqueness/CAS and transactional writer remain Phase 3 work. |
| M2 | **Fixed.** `R2-M2 room nights cost is allocated after total; person_night is explicit`. night = price × quantity (nights) × rooms (default one); person_night explicitly multiplies participants. Allocate per person only after calculating total. **Commit-message notes (no commit made): the old night-unit expectation was a bug, not intended behavior; the test freezing participant multiplication was corrected.** |
| M3 | **Fixed.** `R2-M3 reopen uses shared verified identity and organizer authorization`. `identity.ts` supplies the same platform/organizer authority to both the policy helper and reopen transition, without runtime lifecycle dependencies. Unverified/suspended identities cannot reopen. |
| M4 | **Fixed.** `R2-M4 payment event collision requires confirmed expense`. Only an existing confirmed expense with matching payment content is idempotent success; transfer/repayment/unconfirmed collisions raise explicit `Payment event state conflict`. |
| §1.2 own expense | **Fixed, authorization contract.** `R2-own-expense participants and organizer can edit only their own expense`. Required author member ID, current participation/identity/lifecycle and exact author equality; organizer has no blanket author override. Product writer integration remains deferred. |

The review's larger unimplemented list remains open; these fixes do not establish the corresponding production acceptance cases:

| Review follow-up / spec | Disposition, reason and phase |
|---|---|
| §1.1 platform suspension, group dissolution, ordinary-member removal, protected admins and remaining-trip report | **Deferred, Phase 1 service integration.** Requires typed mutation contracts and persisted authorization/audit; outside this correction scope. |
| §1.1–1.2 minimal nickname/avatar directory and one-off SQL/API isolation | **Deferred, Phase 1 service integration.** Raw member rows still denied; a safe projection/API and actual directory tests are required. Own-expense helper is fixed above, its writer remains unconnected. |
| §1.2 recursive shared-field serializer and embedded private-field/source/draft leakage | **Deferred, Phase 1 projection integration.** Arbitrary JSONB cannot be treated as sanitized output; needs a serializer and product-boundary tests before exposure. |
| §1.3 accept/approve/revoke services and token lookup/authority-at-commit | **Deferred, Phase 1 transaction integration.** Pure invitation contracts are not persisted services. |
| §1.3 concurrent last-seat acceptance/approval/revocation | **Deferred, Phase 1 isolated PostgreSQL integration.** PGlite single-session/CAS tests do not demonstrate two-session contention. |
| §1.3 / A04 persistent binding, simultaneous claims, history preservation, disabling legacy PIN entry points | **Deferred, Phase 1 identity integration.** Requires real transactional writer and product-entry changes; excluded product directories were untouched. |
| §2.1 SSR, seven routes, browser CRUD/CSV, media/Storage/R2/Realtime/export and cache revocation | **Deferred, Phase 1 product integration and A07.** No service wiring or remote verification authorized in this task; client-role spoofing tests remain required at those boundaries. |
| §2.2 reauthentication evidence, durable maintenance audit, banner/exit/timeout | **Deferred, Phase 1 maintenance integration.** Returned audit flags are not persisted audit evidence. |
| §2.3 controlled complete/archive transitions, persistent CAS and scheduled/manual races | **Deferred, Phase 1 lifecycle integration.** Reopen identity fix does not implement these transitions or scheduler. |
| §6.3 preference/history consent (subject/category/purpose/expiry/revoke), per-row MCP grant intersection | **Deferred, Phase 2 consent contracts / Phase 4 MCP integration.** Separate from trip/container write permissions added here. |
| §6.4 persistent idempotency, dependency rollback, lost-response retry and committed receipts | **Partly fixed above at contract level; deferred, Phase 3 transactional writer.** Per-item actual-outcome receipts and failed-row retry are executable in memory; durable unique keys/CAS, rollback, and response-loss integration must be verified with a real writer. |
| §4.2 custom/zero allocations on payment booking, refunds/corrections, DB payment-event uniqueness | **Deferred, Phase 2 payment contracts / Phase 3 persistence / Phase 5 settlement.** Existing equal split remains; collision correction does not add these workflows. |

Rollback for these local changes is inspection/reversal of the scoped diff; no migration has been applied outside disposable PGlite memory. Do not backfill visibility from NULL author, drop all policies, restore broad grants or run the draft against production as a shortcut.

### R2 verification evidence (2026-12-25)

All runs offline, with existing installed dependencies. No production or real Supabase connectivity was exercised. Default Node process isolation reports file-level results; the supplemental run below executes individual assertions. Only existing `MODULE_TYPELESS_PACKAGE_JSON` warnings occurred in successful Node runs.

| Exact command | Result | Local evidence |
|---|---|---|
| `npm test` | Exit 0; 37 files pass, 0 fail/skip | `/tmp/r2-npm-test-final.log` |
| `npm run test:db` | Exit 0; 8 tests pass, 0 fail/skip; inferred baseline unchanged | `/tmp/r2-db.log` |
| `npm run typecheck` | Exit 0; no diagnostics | `/tmp/r2-typecheck-final.log` |
| `npm_config_offline=true npx eslint lib supabase docs --no-warn-ignored` | Exit 2; ESLint has no matching configuration for files under supabase and aborts because that directory is entirely ignored | `/tmp/r2-eslint.log` |
| `npm_config_offline=true npx eslint lib` | Exit 0; no diagnostics; authorized fallback | `/tmp/r2-eslint-final.log` |
| `node --experimental-strip-types --test --test-isolation=none lib/authz/sql-draft.test.ts` | Exit 0; 10 PGlite tests pass, 0 fail/skip | `/tmp/r2-pglite-final.log` |
| `node --experimental-strip-types --test --test-isolation=none 'lib/**/*.test.ts'` | Exit 0; 352 tests pass, 0 fail/skip | `/tmp/r2-lib-final.log` |
| `node --experimental-strip-types --test --test-isolation=none lib/domain/import-contract.test.ts` | Exit 0; 32 tests pass, 0 fail/skip, including both reviewer M1 paths, actual writer failure, receipt-history precedence and mixed pending-row apply | `/tmp/r2-import-final.log` |

RED evidence: the initial R2 unit run executed 7 assertions and failed all 7; the initial R2 SQL run executed 2 assertions and failed both. Additional receipt-history and mixed-mode regressions each failed before their corresponding correction (`/tmp/r2-red-receipt-history.log`, `/tmp/r2-red-mixed-receipt.log`). These are synthetic behavioral failures, not missing-module failures. Final GREEN results are recorded above. No tests were skipped or disabled. The old night-unit test remains and its incorrect expectation was corrected, rather than removing the case.
