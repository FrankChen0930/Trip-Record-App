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

## Exact final verification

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
