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
