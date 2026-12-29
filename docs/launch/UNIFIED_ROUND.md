# Unified round integration — 2026-12-29

Local synthetic verification on `feat/unified-round`. No push, deployment, production database/Auth changes, or Sites plugin changes. No build attempted; the coordinator owns the clean-export build. The single ChatGPT handoff is [SITES_V5_SPEC.md](SITES_V5_SPEC.md), including its complete generated JSON Schema appendix.

## Merge and integration

- Merge commit `a500b37` resolves the manifest as **06 → 07_unified_ai → 08_shared_bookings**. Both new migrations depend on 06; no dependency requires 08 first. The 08 integration helpers are optional when 07 is absent. Hashes were sealed using `node scripts/prod/seal-manifest.mjs`, including after the integration edits.
- Fix commit `2b8e0bd` contains the SQL, handler and regression changes. The merged 01–08 fixture initially reproduced created-trip undo's `items_trip_id_fkey` failure (22 pass, 1 fail). Undo now checks all existing revisions, row snapshots and shared snapshots before removing only the original automatic projections/history. Its source-delete trigger recognizes only that actor/client's running ledger undo and does not recreate cancelled orphan items. Normal source deletion still retains a cancelled linked item. Sync and rollback do not delete source rows; explicit unified undo can delete only its own untouched additions.
- Legacy collaboration now uses the mates content-access guard for assign/claim/planner/status and their history-backed undo, in both the unified SQL gate and HTTP/MCP dispatch. Source/planning writes retain their original edit checks. Strangers and limited-visibility spectators are refused; no participant rows are manufactured. Old four-operation accessible collaboration grants retain their scopes, mode, finite expiry and proposal behavior.
- A stronger regression reproduced private order text in activity's source before/after snapshots even though the linked summary filtered it. Activity now uses the same source-summary privacy projection. Private booking details, wallet fields, order/ticket codes and private links are absent from shared items/history, activity and direct receipts. The projection helper accepts only supplied JSON, has an empty search path and narrow writer execution permission.
- Consent checks migration capability before passing the new write-mode argument, keeping the old RPC usable on a pre-07 backend. The existing pre-07 HTTP/official MCP SDK test now explicitly requests `grantMode: trips`, matching its original restricted-trip expectation under the new accessible default.

## PG17 proofs

`tests/db/unified-ai.test.mjs` now installs 07 and 08 together and rolls them back in reverse order. Its 31 tests include:

- Direct bundled creation of two flights and one lodging, exact retry, three public source-linked summaries and untouched bundled undo.
- Direct source adds/updates and update undo retaining shared identity, assignee/status; booking-add undo leaves no linked orphan item. Later mate edits refuse source/created-trip undo.
- Zero-participant legacy assign/claim/planner/status, collaboration undo and unified-grant summary reads, plus stranger/limited-spectator refusals.
- A real pre-07 four-operation accessible collaboration grant, read/propose/App confirmation, refresh without widening and direct-write refusal.
- Private source text, booking-private details, wallet values, order/ticket codes and private URLs filtered across all public projections.
- Two distinct PostgreSQL backends racing direct source updates, then direct shared-item updates: exactly one success and one version conflict in each race. The runner requires both general and linked-item concurrency proof markers and zero skips.
- Historical unpublished bookings survive 08 reinstallation without publication; tidy preview does not write, one confirmation creates both summaries atomically, exact retries return the same receipt, a fresh preview is empty, and the unified planner ledger remains undoable alongside tidy. Source snapshots remain identical through tidy and 08 rollback/reapply.

## Prior integration verification (before the independent review fixes)

| Command | Result |
| --- | --- |
| `sg docker -c 'node scripts/local/test-db-real.mjs unified shared-bookings travel-mates ai-create ai-production'` | **100 passed, 0 failed, 0 skipped** on disposable PostgreSQL 17. Breakdown: ai-create 21, ai-production-legacy 6, ai-production 13, shared-bookings 13, travel-mates 16, unified-ai 31. |
| `node --experimental-strip-types --test --test-isolation=none lib/ai-connect/*.test.ts features/travel-mates/*.test.ts scripts/local/test-db-real.test.mjs scripts/prod/upgrade.test.mjs scripts/ai-ops/unified-schema.test.ts` | **108 passed, 0 failed, 0 skipped**, exit 0. |
| `npm run typecheck` | Exit 0. |
| `npm test` | **114 passed, 0 failed, 0 skipped**, exit 0; default isolation reports test files. |
| ESLint on the changed AI/server/generator/runner/DB test files | Exit 0, no diagnostics. |
| `node --experimental-strip-types scripts/ai-ops/unified-schema.mjs` | 24 operation schemas plus two App-only tidy RPC schemas. A second generation produced identical hashes for both JSON and the single-document Markdown handoff. |
| `git diff --check` | Exit 0. |
| `npm run build` | Deliberately not run, per coordinator instruction. |

The expanded tests first exposed the FK failure, legacy collaboration gate, activity privacy leak and old-RPC consent incompatibility; all are covered in the final passing suites. No test skips or filtered failures were accepted for the final requested command. Docker/sg and Git metadata writes required sandbox escalation and were approved; no action remains blocked.

The ChatGPT spec contains tools, discovery, scopes, full input/output/envelope schemas, direct/proposal modes, errors, old-grant migration, HTTP/MCP examples, activity/undo and shortest tests. `source_id` is explicitly nullable and typed. Tidy is intentionally App-only (preview plus one confirmation), absent from AI scopes/tools; its RPC schemas live under `appOnly`. Unified undo remains conservative and can refuse unrelated later tracked edits. This round makes no additional browser/live OAuth/build claim beyond the existing branch reports.

## Review fixes — 2026-12-29

The independent review findings from `feat/unified-ai` were all still present after the merge. This fix preserves old authorization boundaries and makes the undo revision guard cover the full schema dependency graph.

- `unified_activity=false` is the migration default, independently of the existing `write_mode=propose` default. Only the new ten-argument consent sets it true; old consent signatures keep it false. A migrated v4-shaped `list_activity` grant still requires `onlyOwnUndoableImportBatches:true` and returns only its caller's own undoable/protected Import batch summaries. The unified RPC independently rejects such grants. New grants see unified events, with shared source sanitization, no wallet/booking-private fields, and App planning/category/formal-itinerary visibility checks.
- `unified_scope_default=false` marks clients present before 07; newly registered clients default true. Git history at `53a145d` rejects omitted/empty scopes with `invalid_scope`, and those old clients retain that exact behavior. For new clients, omitted/empty scope or explicit `trip_record` offers all enabled operations on the one-click consent page. Preview and submission both resolve the persisted client marker; the user still decides. Explicit concrete scopes retain their exact meaning.
- Revision triggers are installed by traversing the actual FK graph from `public.trips`, including every descendant rather than only cascades. A restricted, installer-owned resolver follows FKs for descendants without a trip column; it has no public execution permission. 08 installs guards for its new tables too. All dependency writes, including same-value updates, advance the conservative trip revision. `UNDO_CONFLICT` refuses later work before deleting rows or invoking automatic projection/history cleanup. Rollback removes both compatibility columns and all guards/helpers.

The PG17 inventory has **52 FK graph tables including the root**, plus the polymorphic `public.booking_private_details` dependency. The test asserts exact equality between its fixture inventory and the real FK graph, then performs a later same-value write and verifies revision advancement, refused undo and surviving data for **each of all 53 tables**. Any new FK descendant without a fixture fails the inventory assertion.

| Schema | Guarded tables |
| --- | --- |
| `ai_ops_p4b2` | `confirmations` |
| `ai_ops_p4b3` | `confirmations` |
| `app_destinations` | `segments`, `settings` |
| `app_import` | `batches`, `changes`, `previews` |
| `app_mates` | `history`, `invites`, `items`, `planners`, `proposals`, `tidy_receipts` |
| `app_phase1` | `owner_maintenance` |
| `app_preferences` | `trip_values` |
| `public` | `activity_participation`, `actual_visits`, `booking_payment_events`, `booking_private_details (polymorphic)`, `candidate_list_items`, `candidate_lists`, `candidate_private_notes`, `candidate_votes`, `flight_segment_passengers`, `flight_segments`, `import_batch_items`, `import_batches`, `import_sources`, `invitation_receipts`, `invitations`, `invite_applications`, `legacy_trip_access`, `lodging_stay_members`, `lodging_stays`, `transport_segments`, `travel_timeline_refs`, `trip_accommodations`, `trip_bucket_list`, `trip_category_budgets`, `trip_expenses`, `trip_fx_rates`, `trip_itinerary`, `trip_journals`, `trip_lifecycle_events`, `trip_member_ticket_status`, `trip_memos`, `trip_participants`, `trip_photos`, `trip_plan_snapshots`, `trip_plans`, `trips`, `wallet_item_holders`, `wallet_items` |

Additional PG17 cases verify later participation on an AI itinerary item, trip preferences on an AI-created trip, and shared history/timeline work all survive refused undo. Activity cases exercise a real pre-07 grant through the operation dispatcher, own versus another actor's batches, a new grant's unified activity, direct-RPC refusal for the old grant, old/new consent signatures, private-field filtering and a lost App planning gate. Scope tests use clients registered before/after migration, the broker lookup, preview and consent submission, including omitted, empty, whitespace and umbrella requests.

### Review fix verification

| Command | Exact result |
| --- | --- |
| `sg docker -c 'node scripts/local/test-db-real.mjs unified shared-bookings travel-mates ai-create ai-production'` | Exit 0; **159 passed, 0 failed, 0 skipped** on disposable PostgreSQL 17. Breakdown: ai-create 21, ai-production-legacy 6, ai-production 13, shared-bookings 13, travel-mates 16, unified-ai 90 (including 53 dependency subtests). Both unified independent-backend concurrency proofs and all required mates/create proofs were present. |
| `node --experimental-strip-types --test --test-isolation=none lib/ai-connect/*.test.ts features/travel-mates/*.test.ts scripts/local/test-db-real.test.mjs scripts/prod/upgrade.test.mjs scripts/ai-ops/unified-schema.test.ts` | Exit 0; **109 passed, 0 failed, 0 skipped**. |
| `npm run typecheck` | Exit 0. |
| `npm test` | Exit 0; **114 passed, 0 failed, 0 skipped** (default isolation counts test files). |
| `npx eslint lib/ai-connect/handler.ts lib/ai-connect/http.ts lib/ai-connect/oauth.ts lib/ai-connect/operations.ts lib/ai-connect/runtime.ts lib/ai-connect/unified.test.ts tests/db/unified-ai.test.mjs` | Exit 0, no diagnostics. |
| `node --experimental-strip-types --test --test-isolation=none scripts/ai-ops/unified-schema.test.ts` after the documentation changes | Exit 0; **1 passed, 0 failed, 0 skipped**; the embedded and generated schema contracts still match. |
| `node scripts/prod/seal-manifest.mjs` | Exit 0; resealed only the changed 07/08 migration hashes. |
| `git diff --check` | Exit 0. |

Intermediate checks exposed an incomplete dependency fixture and the legacy consent wrapper's function-execution/rollback ownership mismatch. The final implementation keeps the original legacy consent routines and owners, and the full passing PG17 run includes their compatibility and exact rollback checks. No production data, migrations, OAuth settings, deployment or push were performed. Undo remains deliberately conservative: unrelated later tracked writes can also cause `UNDO_CONFLICT`.
