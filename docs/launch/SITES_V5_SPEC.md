# Sites v5 / Claude remote MCP — unified AI contract

2026-12-29, `feat/unified-ai`, local implementation after production SQL 01–06 plus `07_unified_ai.sql`. This is the ChatGPT-side change specification; no Sites plugin was modified or deployed. All examples are synthetic. Shared-bookings additions from the other branch are explicitly reserved below.

## Client changes

Use one OAuth connection per client. A client can request `scope=trip_record` or omit scope to offer every currently enabled operation. Keep the existing two Sites v4 clients working: explicit scopes remain supported, old grants keep their exact operations, trip mode/list/exclusions and expiry. Do not combine their stored tokens, silently upgrade either grant, or require manual revocation before reconnecting. Separate clients (including Claude) connect/revoke independently.

The App reuses its logged-in session, otherwise offers Google login. Consent defaults to current/future accessible trips and all enabled operations. The primary button is **連接旅行紀錄**; **允許 AI 直接執行可復原的修改** is checked. Unchecking selects `propose`; advanced read-only selects `read_only`. Advanced trip lists/exclusions/disabled ops take effect immediately. Revocation lives at `/settings/connections`.

Call tier2 tools only when the user explicitly asks for the modification; the initial direct-write consent does not authorize autonomous changes.

Update the Sites tool dispatcher to accept both `data.status=applied` and `pending`. Say a modification happened only after an applied receipt; show the App confirmation URL for pending proposals. Never ask the user to paste credentials or tokens into chat. Reuse the same request ID and identical body after a transport timeout. A new intention needs a new request ID.

| Tool | v5 behavior |
| --- | --- |
| `list_trips`, `get_itinerary`, `list_candidates`, `get_vote_summary`, `list_drafts` | Keep existing reads/pagination. Accessible grants include newly created/joined trips live. |
| `get_shared_summary` | Keep public summary/participants/planner projection; private wallet details are excluded. |
| `list_activity` | Use `{tripId}` for the unified ledger and its `tripVersion`. The legacy `onlyOwnUndoableImportBatches:true` variant remains an Import-only compatibility path. |
| `create_trip`, `add_flight`, `add_lodging`, `add_candidates`, `create_plan_draft` | Execute for direct grants; return App proposal for propose grants. Drafts stay inactive. |
| `update_flight`, `update_lodging` | New. Source booking ID uses normal App booking ownership/CAS and preserves passengers/guests; shared item ID uses public mates RPC/CAS. |
| `assign_owner`, `claim_owner`, `set_planner`, `set_booking_status` | New. Shared item/planner CAS; assignment accepts participant reference or null, claim uses the authenticated member. Planner is a marker, never admin authority. |
| `add_itinerary_item`, `update_itinerary_item` | New. Normal formal itinerary activity; bounded local day/time, row CAS on update. |
| `undo_operation` | New. Undo the same user's/client's applied operation, guarded against later edits/references. |
| `add_expense` | Always App confirmation with payer/split selection, even for direct grants. |
| `propose_shared_update` | Keep v4 semantics: always an App proposal. Do not reinterpret it as direct. Use the named v5 tools for direct shared updates. |
| `undo_action` | Deprecated Import-batch proposal path; accepted for compatible old grants, omitted from discovery after 07. Use `undo_operation` for unified receipts. |

Deletes, bulk overwrites, members/admin, publication and other irreversible/financial capabilities have no new direct tool. Unsupported operations are not advertised.

## Discovery and authorization

- `GET /.well-known/oauth-authorization-server` and `GET /.well-known/oauth-protected-resource` (including the existing `/api/mcp` resource metadata route).
- Authorization `/oauth/authorize`, DCR `/oauth/register`, token `/oauth/token`, revocation `/oauth/revoke`.
- Public client, `token_endpoint_auth_method=none`; authorization code + S256 PKCE only. Exact preapproved redirect URI, `response_type=code`, `code_challenge_method=S256`, `client_id`, optional `state`, and **`resource=<APP_ORIGIN>/api/mcp`** are required. Use that same resource for HTTP operations and MCP token exchanges. No client secret.
- Metadata's `scopes_supported` and `trip_record_proposals_supported` intersect current DB capability with configuration. Failed capability lookup hides writes/shared scopes. `trip_record_write_modes_supported` is `["direct","propose","read_only"]`; default mode is `direct`; refresh idle is 90 days.
- `trip_record` is an authorization umbrella, not an operation. Omitted scope has the same new-consent meaning. Token responses list the concrete granted operation scopes. The stored scope set is a ceiling, never expanded during refresh; future enabled tools require re-consent.
- `MCP tools/list` further intersects concrete grant operations, write mode, feature switch and DB capability. Clients must use its live list or discovery, rather than assuming every schema entry is enabled. A legacy trip can still return `MATES_FORBIDDEN` for a collaboration call without invalidating the grant or trip list.

Complete recognized scope vocabulary (07):

```text
trip_record
list_trips get_itinerary list_candidates get_vote_summary list_drafts list_activity
get_shared_summary propose_shared_update
create_trip add_flight update_flight add_lodging update_lodging
assign_owner claim_owner set_planner set_booking_status
add_candidates create_plan_draft add_itinerary_item update_itinerary_item undo_operation
add_expense undo_action
```

New grants default to `grant_mode=accessible`: the App's `app_can_read_trip` predicate is evaluated live, with exclusions applied. It is not a snapshot of `trip_participants`. Explicit `trips` and historical `created` modes remain supported. Having an operation in a grant does not create editing/participant rights on a trip. Every invocation checks current member/client/grant/trip rights. No eligible App group yields `NO_ELIGIBLE_GROUP` for direct trip creation; the user can establish an eligible group in the App and retry.

Access tokens last five minutes. New grants have infinite DB expiry (`expiresAt:null` in the connections UI/API). A refresh token is single-use and rotates to `min(now+90 days, finite grant expiry)`. Reusing a spent token revokes its entire grant, including newer tokens; do not race refresh requests or retry an already consumed token. Reconnect after idle expiry, revocation or reuse. Membership suspension and client disablement also refuse refresh and operation requests. Losing a trip removes its access immediately while keeping unrelated trips available.

Old 30-day grants keep the finite grant expiry, even on a successful refresh after migration. **One re-consent** is required to obtain the new lifetime, modes or additional scopes. Activation replaces only the same user's/same client's old grant inside the successful code-exchange transaction; cancellation, bad PKCE, expiry or token-insert failure leaves the old grant intact. Reconnection never requires revoking first.

## JSON Schemas

The full machine-readable input, HTTP request, output envelope and token schemas are [SITES_V5_SCHEMAS.json](SITES_V5_SCHEMAS.json). For operation `op`, select `operations[op].inputSchema` / `.httpRequestSchema` / `.outputSchema`, with the document's `$defs` in scope. It contains every recognized operation, including the clearly deprecated Import variant. These are JSON Schema 2020-12; nullable target IDs use a standard string/null type union.

Inputs come directly from `mcpTools`; tier2 schemas are also checked byte-for-structure against the SQL validator schemas. Regenerate with:

```bash
node --experimental-strip-types scripts/ai-ops/unified-schema.mjs
```

All inputs reject unknown keys. User/client/actor/channel/grant/confirmation identities are server-derived. `memberId` is allowed only as the **target participant** of `assign_owner`/`set_planner`; it never changes the caller. A request body is limited to 16 KiB. Schema validity is necessary but calendar dates, IANA zones, positive durations, accessible references, plan limit and lifecycle permissions are checked semantically too.

Tier2 scope is `{tripId,requestId,expectedVersion?}`; request IDs are 1–128 characters. Its `expectedVersion` is the unified **trip revision**, obtained from `list_activity.tripVersion`, not `trips.version`. It is optional for backward-compatible insert calls; when omitted a direct call takes a fresh locked snapshot; a pending proposal retains its preparation snapshot and refuses confirmation after intervening changes. v5 clients should supply it whenever editing a previously read trip. Entity updates additionally require top-level `expectedVersion`: booking/shared item/planner version or itinerary `import_revision` returned as `version`. A new planner uses version 0. Do not copy a trip revision into an entity version.

`create_trip` has no existing target row; its request ID and atomic generated identity protect retries. It chooses an eligible personal group first, otherwise the first eligible group by ID, and creates a normal private App trip. No invented participants, expenses or payments. Booking status `tentative` maps to pending/draft; `confirmed` maps to booked/reserved. A URL alone never marks a booking confirmed. Source-booking updates retain unsupplied private fields and member assignments; only the caller's linked reservation marker is updated.

Candidates use ordinary App category permissions (e.g. `attraction`, `restaurant`, `cafe`, `shopping`, `accommodation`, `other`), unique client refs and selected refs; they are additions, not automatic merges or overwrites. Drafts require `active:false`, authorized existing candidate IDs, valid trip-relative day/time placements with no overlap, and fewer than three existing plans. Both work with `app_import.state.enabled=false`, using the per-op writer; existing ImportService and paste/WebMCP workflows remain intact. Their resulting rows are readable through normal App candidate/draft reads.

An applied response contains `status`, `operationId`, `operation`, `tripId`, `tripVersion` plus applicable `createdIds`, `id`, `version`, `draftId` or `history_id`. A pending unified response includes `authorizationId`, `content`, `expiresAt`, `operation`, `tripId` (null for create), and `confirmationUrl`. Old `add_expense` and `propose_shared_update` retain their smaller pending envelopes. HTTP adds a request ID; MCP serializes the same `{ok,data}` / `{ok:false,error}` as a text content item and sets `isError`.

## HTTP and MCP examples

Use real connector-managed tokens in memory. The following commands are examples, not production actions performed in this round. `APP_ORIGIN`, `ACCESS_TOKEN`, `CLIENT_ID`, `REFRESH_TOKEN` and callback/PKCE values are provided by the connector's own OAuth flow; never include their values in public logs.

```bash
curl -sS "$APP_ORIGIN/.well-known/oauth-authorization-server"
curl -sS "$APP_ORIGIN/.well-known/oauth-protected-resource"
curl -sS -X POST "$APP_ORIGIN/oauth/token" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'grant_type=refresh_token' \
  --data-urlencode "client_id=$CLIENT_ID" \
  --data-urlencode "resource=$APP_ORIGIN/api/mcp" \
  --data-urlencode "refresh_token=$REFRESH_TOKEN"
```

Persist the returned rotated refresh token atomically. Authorization-code exchange instead sends `grant_type=authorization_code`, `code`, `redirect_uri`, `code_verifier`, `client_id` and the same `resource`.

```bash
curl -sS -X POST "$APP_ORIGIN/api/ai/v1/operations" \
  -H "Authorization: Bearer $ACCESS_TOKEN" -H 'Content-Type: application/json' \
  --data '{"operation":"list_trips","input":{"limit":20}}'

curl -sS -X POST "$APP_ORIGIN/api/ai/v1/operations" \
  -H "Authorization: Bearer $ACCESS_TOKEN" -H 'Content-Type: application/json' \
  --data '{"operation":"add_candidates","input":{"scope":{"tripId":"44000000-0000-4000-8000-000000000080","requestId":"synthetic-v5-add-1","expectedVersion":0},"candidates":[{"clientRef":"cafe-a","name":"合成咖啡館","category":"cafe"}],"selectedRefs":["cafe-a"]}}'
```

Use the actual revision from `list_activity`, not the illustrative `0`. A direct result is:

```json
{"ok":true,"data":{"status":"applied","operationId":"44000000-0000-4000-8000-000000000091","operation":"add_candidates","tripId":"44000000-0000-4000-8000-000000000080","tripVersion":2,"createdIds":["44000000-0000-4000-8000-000000000092"]},"requestId":"44000000-0000-4000-8000-000000000093"}
```

For a propose grant the same request yields `status:pending` and a URL such as `<APP_ORIGIN>/trip/<tripId>/ai-confirm/<authorizationId>`; create-trip proposals use `/ai-confirm/<authorizationId>`. Only the logged-in user's App confirmation event can confirm stored content. Tools expose no confirm/execute flag or arbitrary App-confirmation RPC.

Claude uses stateless Streamable HTTP at `/api/mcp`, the same bearer and the same operation schemas:

```bash
curl -sS -X POST "$APP_ORIGIN/api/mcp" \
  -H "Authorization: Bearer $ACCESS_TOKEN" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"synthetic-client","version":"5"}}}'

curl -sS -X POST "$APP_ORIGIN/api/mcp" \
  -H "Authorization: Bearer $ACCESS_TOKEN" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  --data '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'

curl -sS -X POST "$APP_ORIGIN/api/mcp" \
  -H "Authorization: Bearer $ACCESS_TOKEN" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  --data '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_trips","arguments":{"limit":20}}}'
```

The MCP response contains `result.content[0].text`, a JSON string with the operation envelope. Do not treat HTTP 200 alone as a successful tool call: also inspect `isError` and the serialized `ok`.

## Activity, undo and errors

```json
{"operation":"list_activity","input":{"tripId":"44000000-0000-4000-8000-000000000080"}}
```

Returns `{tripVersion,items}` (at most 100 latest applied operations). Each event identifies user + client, operation ID/time, filtered before/after row snapshots, collaboration before/after, undo target and an advisory own-client `undoable` flag. Private wallet row snapshots are omitted from this projection. Internal snapshots/requests are not broker- or user-readable tables. Another client's operation can be seen within the trip's authorized activity, but this client can undo only its own user's/client's receipt.

```json
{"operation":"undo_operation","input":{"scope":{"tripId":"44000000-0000-4000-8000-000000000080","requestId":"synthetic-v5-undo-1"},"operationId":"44000000-0000-4000-8000-000000000091"}}
```

Undo is itself idempotent and logged. Ordinary undo checks all captured row snapshots and a conservative whole-trip revision: **any later tracked trip edit/reference can refuse undo**, even an unrelated one or an edit that restores the old values. Mates undo additionally uses its public history/version guard. Source-booking undo compares the shared snapshot as well, so it cannot overwrite a later mate's summary edit. Newly referenced/voted candidates are protected. A created-trip undo returns `tripRemoved:true` and removes only its untouched creation, creator participant and own timeline references; it is not a general trip-delete capability. Repeating an original successful request returns its original receipt even after undo; consult activity for current state. The same still-active grant may replay its exact completed create-trip undo receipt and read that removed trip's own audit events; current explicit trip restrictions/exclusions still apply. This exception never authorizes reading an existing trip after access is lost, nor skips member/client/grant revalidation.

| HTTP status / code | Meaning / action |
| --- | --- |
| 401 `invalid_token` | Missing, expired, revoked, changed or disabled connection. Refresh once if appropriate; otherwise reconnect. |
| 403 `FORBIDDEN`, `MEMBER_REQUIRED`, `TRAVEL_FORBIDDEN`, `MATES_FORBIDDEN` | Current grant, member or per-trip permission refuses the action. Legacy collaboration refusal does not break other trips. |
| 403 `WRITE_TOOLS_DISABLED` | Server write switch is off. Never claim a proposal or write happened. |
| 403 `NO_ELIGIBLE_GROUP`, `TRIP_FORBIDDEN` | Establish/select an eligible App group before creating a trip. |
| 404 `NOT_FOUND` | Hidden, no-longer-accessible or missing target; do not distinguish its existence. |
| 400 `INVALID_INPUT`, `INVALID_ID`, `CANDIDATE_INVALID`, `DRAFT_INVALID_STOP`, `DATE_OUT_OF_RANGE` | Correct schema, category, date/time or target reference. |
| 400 `MATES_INVALID`, `MATES_PRIVATE_OR_INVALID`, `MATES_PUBLIC_URL_REQUIRED`, `MATES_ASSIGNEE`, `TRAVEL_MEMBERS_REQUIRED`, `TRAVEL_INVALID_MEMBER`, `TRAVEL_INVALID_FIELDS` | Invalid shared/public fields, URL, target participant or booking members. |
| 409 `VERSION_CONFLICT`, `TRAVEL_VERSION_CONFLICT`, `MATES_CONFLICT`, `RECONFIRM_REQUIRED`, `PROPOSAL_CONFLICT`, `DRAFT_TIME_CONFLICT`, `PLAN_LIMIT` | Read current values and obtain a fresh user decision/request ID. Never silently overwrite. |
| 409 `IDEMPOTENCY_CONTENT_CONFLICT`, `MATES_REPLAY_MISMATCH` | Same request ID with a different body; do not retry with changed content. |
| 409 `UNDO_CONFLICT`, `UNDO_REFUSED` | Later work or an ineligible/already-undone operation protects the data. |
| 409 `MATES_PROPOSAL_EXPIRED` | Generate a fresh proposal for App review. |
| 503 `OPERATION_REFUSED`, `AUTHORIZATION_UNAVAILABLE`, `DATA_UNAVAILABLE` | Backend/configuration cannot safely answer. No internal database detail is returned. |

Legacy Import confirmation codes remain bounded errors, normally 403: `LEGACY_DRAFT_UNAVAILABLE`, `CONFIRMATION_REQUIRED`, `CONFIRMATION_SCOPE_CHANGED`, `PROPOSAL_REFUSED`, `DRAFT_CANDIDATE_FORBIDDEN`, `DRAFT_SETTINGS_UNAVAILABLE`, `CANDIDATE_UPDATE_UNSUPPORTED`, `DRAFT_IMPORT_UNSUPPORTED`, `INVALID_RECEIPT`, `BATCH_FORBIDDEN`, `RECEIPT_CHANGED`. OAuth endpoints return `{error}` with existing standard OAuth codes, including `invalid_grant` on spent/expired refresh. MCP JSON-RPC parsing errors use the protocol envelope; operation errors use the same code/status pair as HTTP.

## Shortest verification

1. On a synthetic local account, connect with no scope or `trip_record`: the first page already enables **連接旅行紀錄**. Click once. Check concrete scopes, accessible mode, direct mode and infinite grant expiry.
2. List trips and activity; add one candidate using a fresh request ID/revision. Expect applied, read it through `list_candidates`, retry unchanged and compare exact receipt. Change the name with the same request ID: expect conflict.
3. Undo by operation ID; verify the row is gone. Add another candidate, edit it as a second mate, and verify undo refuses. Run the same calls over MCP and compare envelopes.
4. Create a trip / accept an invite and list again without reconnecting. Revoke, suspend or remove access and verify requests stop. Rotate refresh twice, then reuse the first spent token: all tokens from that grant fail.
5. Connect in propose mode, add a candidate and inactive draft, confirm in App; check `app_import.state.enabled` is still false. Expense must still be pending on a direct grant.
6. Keep an old finite grant and explicit scopes: refresh does not widen or extend it. One re-consent changes only that client. A legacy no-participant trip remains listable; its collaboration may return `MATES_FORBIDDEN` until 08 lands.

Automated commands (no browser e2e):

```bash
sg docker -c 'node scripts/local/test-db-real.mjs unified-ai ai-create'
node --experimental-strip-types --test --test-isolation=none lib/ai-connect/*.test.ts scripts/local/test-db-real.test.mjs
npm run typecheck
npm test
npm run build
```

## RESERVED — shared flight/lodging tools from feat/shared-bookings

**Owned by the other worker / not implemented or edited in this branch:** `supabase/production/ai/08_*`, `app_mates.allowed` legacy fallback, automatic source-linked shared summaries, public URL policy, existing-booking tidy-up, travel-mates UI and private-wallet UI. Existing public `app_mates_*` signatures stay compatible.

Coordinator/other branch should fill in its additional tool names, source-link projection fields, input/output schemas, public hotel/map URL examples and the one-time tidy-up preview/confirm contract here. Existing private bookings must not be bulk-published. After both branches merge, verify auto-summary source updates/undo, created-trip undo with linked summaries, planner/assignee history, legacy fallback and private isolation together. This branch's PG17 tests use 01–07 and public mates RPCs; they do not claim verification of an unmerged 08 implementation.
