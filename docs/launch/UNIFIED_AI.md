# Unified AI — 2026-12-29

Local only, branch `feat/unified-ai`, baseline `53a145d`. No push, deployment, production DB or Auth changes. Synthetic fixtures only. Sections A/B/C and AI portions of F; `08_*`, app_mates internals and travel-mates/wallet UI belong to the other worktree.

## Inventory

- No AGENTS.md exists in this worktree or ancestors. Read the shared instructions at the main checkout's AGENTS.md, STATUS.md and the full external round spec. Current source takes precedence over old status summaries.
- `lib/ai-connect`: OAuthStore uses pending grants (`revoked_at=infinity`), S256 PKCE, 5-minute access, rotating refresh, reuse revocation and same-user/client activation. Both grant and refresh currently end at 30 days. Broker has no App table access; runtime issues a short caller JWT, checks membership and effective trips, then rechecks after operations.
- `ConnectionPage` backs `/oauth/authorize`, `/settings/connections`, `/ai-confirm` and trip confirmations. It starts with empty ops/trips, mode `trips`; no automatic default initialization. Consent POST also probes app_mates for every selected trip, wrongly failing whole legacy grants. Connections revoke independently.
- HTTP `/api/ai/v1/operations` and MCP `/api/mcp` share `runOperation`. MCP input schemas come from create-input plus manually built read/import schemas. Discovery has separate offline/DB capability branches. Existing public ops: 5 reads, activity, candidate/draft/undo proposals, create_trip/add_flight/add_lodging/add_expense proposals, shared summary/update proposals.
- SQL `01` creates OAuth/grants/proposals and broker ACLs; `02` installs App-only confirmations around ImportService; `03` adds inactive drafts; `04` adds restricted ai_create_writer, future trip modes, pending grant activation and create/booking proposals; `05` adds expense confirmation; `06` adds app_mates shared summary/proposal RPCs. Manifest seals these in order and records rollbacks. No `07` exists at baseline.
- Candidates/drafts: `InternalOperations → ImportService → SupabaseImportRepository/Authorizer → app_import_access/read/prepare/apply`. `app_import.guard/allowed` require `app_import.state.enabled`, active phase1, writable participant/organizer and nonlegacy trip. State defaults false; discovery deliberately hides candidates/drafts. Draft additionally depends on destinations/day-zero, dates/timezone, authorized candidates, max 3 plans, no overlaps, and must not activate the plan. Flipping an env flag alone cannot fix this.
- Existing candidate/plan/itinerary tables have import revision triggers independent of the Import feature switch. Unified operations can use narrow inserts and App permissions without enabling the global Import adapter or modifying its legacy confirmations.
- `scripts/local/test-db-real.mjs` selects tests by filename substring and runs disposable PG17 containers with synthetic fixtures. `pgliteFixture({disposableReal:true,mates:true})` loads App upgrades and SQL 01–06; concurrency proof must use independent PG connections.
- Legacy access must use `app_can_read_trip` / App authorization, never participant existence for the grant. app_mates has its own per-trip checks and remains another worker's responsibility.

## Design / implementation order

1. Inventory/design commit (this document).
2. Append `07_unified_ai.sql` and rollback; preserve old grant expiry, ops, trips and proposal mode. New grants use infinite expiry, accessible mode and direct/propose/read_only. Refresh idle window 90 days, capped by any finite legacy grant expiry.
3. Add a narrow unified ledger/execute/confirm/undo path with row snapshots, revision guards, actor user/client, body-bound request IDs and CAS. Reuse ai_create for creates/bookings and public app_mates RPCs for collaboration. Candidate/draft inserts bypass only the Import feature gate, retaining App permissions and reference validation.
4. Route HTTP/MCP through the same capability, schema and execution definitions. Old tokens retain their exact operations and default to proposal mode.
5. Initialize one-click consent on data load; advanced settings immediately update submitted state, with reasons for disabled actions. Document Sites v5 schemas/examples/migration and other-branch shared-summary section.

## Verification

Required: affected unit tests, disposable PG17 unified suite plus relevant old suites, `npm run typecheck`, `npm test`, production build where environment permits. No browser e2e (coordinator owns it). Exact results and limitations will be recorded after execution.

## Implemented behavior

- 07 adds `write_mode` (existing grants default to `propose`) and infinite expiry for newly minted grants, without rewriting any existing ops/trips/exclusions/modes/expiry. OAuth accepts omitted/umbrella/explicit scopes; metadata, consent and MCP use the same DB capability intersection. Refresh is rotating 90-day sliding idle, always capped by a finite old grant expiry; spent-token reuse revokes the grant. Membership status is locked/revalidated during exchange and writes.
- Unified tier2 operations share strict SQL/MCP schemas, user+client request idempotency, trip/entity CAS, a persistent before/after ledger and undo. Normal rows use App guards; collaboration calls only existing public mates RPCs. Activity hides private wallet snapshots and refuses planning snapshots to summary-only observers. The whole-trip undo revision guard is deliberately conservative and can reject an unrelated later edit as well.
- Candidate/draft operations use narrow App-authorized inserts and existing row revision triggers, independently of ImportService's global feature switch. PG17 verifies normal App candidate/draft read visibility while `app_import.state.enabled=false`. Existing paste/WebMCP/ImportService entry points remain unchanged.
- Booking undo cleans up only its own newly created source/wallet/timeline rows. Created-trip undo removes its creator participant only after all snapshot/reference guards pass. The original live grant can replay that exact successful undo receipt and read its own removed-trip audit events, subject to current explicit trip restrictions/exclusions; final checks still enforce active member/client/grant. Other lost-access cases remain refused.
- Consent initializes all enabled ops, accessible future-trip mode and checked direct-write permission on load. No apply-default step remains. Advanced choices update submitted state immediately; disabled consent/proposal controls have visible reasons. Settings show mode, infinite expiry/idle behavior and independent revocation.

## Verification results

All local, synthetic, no browser e2e, no push/deploy/production access.

| Command | Exact result |
| --- | --- |
| `sg docker -c 'node scripts/local/test-db-real.mjs unified-ai ai-create'` | **44 pass, 0 fail, 0 skip**: unified 23, old create 21. Both independent-backend proof markers emitted. Includes apply/reapply/rollback, old grant expiry, sliding refresh/reuse, new/joined/lost trips, direct/propose/read-only, every tier2 family, source/shared undo, bundled trip undo, retry, CAS, tier3 and legacy trips. |
| `node --experimental-strip-types --test --test-isolation=none --test-reporter=tap lib/ai-connect/*.test.ts scripts/local/test-db-real.test.mjs` | **71 pass, 0 fail, 0 skip**. Includes first-click defaults, scope compatibility, HTTP/MCP equality, strict shared schemas and removed-trip final recheck safety. |
| `npm run typecheck` | Exit 0. |
| `npm test` | **113 pass, 0 fail, 0 skip** (default runner reports test files; focused command above reports individual cases). |
| ESLint on changed AI/server/generator/DB-runner/test files | Exit 0, no diagnostics. |
| `git diff --check` | Exit 0. |
| Schema generation / consistency | 24 recognized operations; generated input schemas match MCP, tier2 SQL schemas match MCP. |
| `npm run build` | **Blocked by local dependency layout**: `node_modules` symlinks to another worktree; Turbopack cannot resolve `next/package.json` inside this root. |
| `npm run build -- --webpack` | **Also blocked** before compilation: Next cannot parse TypeScript `--showConfig` output in this shared dependency layout. Build is not claimed passing. No dependency/config workaround committed. |

The coordinator owns mobile/desktop browser and live OAuth end-to-end checks. The 08 branch is not present here: combined source-linked auto-summary/undo, legacy fallback, tidy-up and private-wallet behavior must be verified after merging both branches. In particular, created-trip undo with 08's linked summary foreign keys must be verified together; this branch only proves the 01–07 schema. See the clearly reserved section of [SITES_V5_SPEC.md](SITES_V5_SPEC.md).

## Commits and files

Implementation commits: `1d70c13` inventory/design; `9128be0` SQL/PG17; `42b8927` server/OAuth; `2c8d464` consent UI; `06c5022` undo/activity safety. The final documentation commit contains this report, the Sites spec, complete JSON Schemas and deterministic generator.

Changed files (no `08_*`, app_mates internals, travel-mates UI or wallet UI):

- `app/api/ai/connect/proposals/[id]/route.ts`
- `lib/ai-connect/ConnectionPage.tsx`, `consent-options.ts`, `handler.ts`, `http.ts`, `labels.ts`, `mcp.ts`, `oauth.ts`, `operations.ts`, `runtime.ts`, `unified-input.ts`
- `lib/ai-connect/oauth.test.ts`, `runtime.test.ts`, `shared-operations.test.ts`, `unified.test.ts`
- `supabase/production/ai/07_unified_ai.sql`, `07_unified_ai.rollback.sql`, `supabase/production/manifest.json`
- `scripts/local/test-db-real.mjs`, `tests/db/unified-ai.test.mjs`, `scripts/ai-ops/unified-schema.mjs`
- `docs/launch/UNIFIED_AI.md`, `SITES_V5_SPEC.md`, `SITES_V5_SCHEMAS.json`
