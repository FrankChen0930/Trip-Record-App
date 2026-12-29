# Shared bookings (D/E)

## Inventory and implementation contract

Inspected `06_travel_mates.sql`: isolated app_mates items/planners/history; participant-only access, CAS writes, request receipts, undo, explicit share and sensitive field validation. Existing share has no source identity and can duplicate. Public RPC signatures must remain compatible.

Normal App `features/travel/api.ts` calls `app_save_travel_booking`; WalletPage shows private flights/stays/wallet and an explicit ShareSummary. AI `ai_create.confirm` also calls the same booking RPC for flights/stays and separate wallet rows. Flight passengers, lodging guests, booking_private_details and wallet holders retain their private RLS. AI status lives on the private wallet; source lodging has no booking status. A URL is never evidence of booking.

Trip list access uses `app_can_read_trip` / `app_trip_role`: active organizer, explicit participant, or non-private trip's group member. Legacy fallback must reproduce this rule for arbitrary assignee candidates, without inserting participant rows. Explicit-participant trips retain participant-only collaboration.

08 depends only on 06 (and its existing baseline). Source triggers cover every write path; unique (kind, source_id) prevents duplicates. Source summaries use allowlisted columns, sanitize text and public URLs, never read private tables. Source edits increment item version only when public data changes; preserve item status/assignee. Source deletion cancels linked items. Historical source rows are not published during installation: tidy preview + one transaction confirmation checks an opaque public-field fingerprint. Rollback preserves flights/lodging and shared items, restoring 06 routines.

Work remains local, synthetic fixtures only; no push/deploy/production access.

## For SITES_V5_SPEC

`get_shared_summary` keeps the existing `app_mates_shared_summary(p_trip uuid, p_grant uuid default null)` RPC and existing grant check. 08 introduces no OAuth, grant or operation changes. Backend integration must install 06 then 08; 07 is not a dependency. Existing WebMCP/remote/paste calls retain their signatures.

Output object:

| Field | Type / meaning |
| --- | --- |
| `tripId` | UUID of the requested trip |
| `participants` | Array of `{id: UUID, nickname: string}`. Active explicit participants; for a trip with zero participant rows, active bound members who satisfy the normal trip-list read rule. Nicknames are filtered by the existing 06 projection. |
| `planner` | `{member_id: UUID \| null, version: integer}`; version 0 when unset. Marker only; never grants authority. |
| `items` | Array of the objects below, including cancelled items; sorted by item UUID. |

Each item: `{id, trip_id, kind, summary, status, assignee, version, source_id}`. `id` is the **shared item UUID**, required for existing update/proposal RPCs; never substitute `source_id`. `source_id` is a flight_segments/lodging_stays UUID, or null for standalone manually created summaries. Unique `(kind, source_id)` means retries/updates retain the same item ID. `kind` is `flight` or `lodging`. `version` starts at 1 and increases on a public source change or a collaboration change. Always use the latest version; source updates can invalidate a pending change. `assignee` is a candidate member UUID or null (including stale assignments hidden on read).

`summary` is an object containing only strings:

- Flight: `name`, `flight_no`, `dep_airport`, `arr_airport`, `dep_terminal`, `arr_terminal`, `dep_local`, `arr_local`, `dep_tz`, `arr_tz`. Local timestamps use `YYYY-MM-DDTHH:mm:ss` (existing manual items may omit seconds). Time zones are IANA names.
- Lodging: `name`, `address`, `check_in`, `check_out`, `map_url`, `website_url`; existing/manual summaries can also contain `description`. Dates are `YYYY-MM-DD`; checkout is exclusive. URLs are reviewed public links or empty strings. AI's existing lodging `url` is stored in source `map_url`; 08 classifies it into a public map or public information URL. Private order links are omitted. No notes, guest/passenger names, private contacts, prices, payment proof, booking/order/ticket codes or private details are projected.

Status is exactly `pending` (待確認), `booked` (已預訂), or `cancelled` (已取消). Newly linked source items start pending, with null assignee. A URL, wallet reservation/payment status, or source-row existence never infers booked. Source sync preserves user-selected status/assignee and planner; source deletion marks the linked item cancelled and retains its identity. A linked public summary is edited through its original flight/lodging source; changing its status or assignee uses existing `app_mates_write` / proposal APIs. Undo uses existing history IDs and version checks and cannot restore an obsolete source summary.

Example (synthetic):

```json
{"tripId":"44000000-0000-4000-8000-000000000080","participants":[{"id":"44000000-0000-4000-8000-000000000011","nickname":"合成旅伴"}],"planner":{"member_id":null,"version":0},"items":[{"id":"44000000-0000-4000-8000-000000000901","trip_id":"44000000-0000-4000-8000-000000000080","source_id":"44000000-0000-4000-8000-000000000902","kind":"lodging","summary":{"name":"合成住宿","address":"合成街","check_in":"2035-01-16","check_out":"2035-01-20","map_url":"","website_url":"https://www.booking.com/hotel/kr/synthetic.html"},"status":"pending","assignee":null,"version":1}]}
```

Errors preserve existing message codes:

| Code | Caller behavior |
| --- | --- |
| `MATES_FORBIDDEN` (SQLSTATE 42501) | No active trip collaboration access, stranger, or invalid/revoked/out-of-scope grant. Recheck access; do not retry blindly. |
| `MATES_CONFLICT` (40001) | Version changed, source changed since tidy preview, or preview no longer matches. Read again and show a fresh preview. |
| `MATES_ASSIGNEE` | Assignee/planner is not a current candidate. Refresh participants. |
| `MATES_PRIVATE_OR_INVALID` / `MATES_PUBLIC_URL_REQUIRED` / `MATES_INVALID` | Validate inputs; never retry by moving private content into another field. |
| `MATES_SOURCE_EDIT_REQUIRED` (new) | A linked item's summary was changed through item write; edit the source flight/lodging instead. Status and assignment remain editable. |
| `MATES_REPLAY_MISMATCH` | Same request UUID with different content. Use a fresh user action and preview. |

The one-time App tidy flow calls `app_mates_tidy_preview(p_trip)` → array of `{kind, source_id, summary, status:"pending", token}`. Display the whole list, then call `app_mates_tidy(p_trip, p_preview, p_request UUID)` with that exact array and a stable request UUID. Response: `{item_ids: UUID[]}`. Identical retry returns the receipt; a fresh preview after success is `[]`. Confirmation verifies source versions and the full extractable public projection, locks the sources, and creates all items atomically. It does not accept arbitrary new public payloads or touch private rows. These are App-confirmed bulk publication RPCs, not new direct AI operations.

URL policy accepts HTTPS public hotel/property information and map patterns; denies userinfo, ports, fragments, percent-encoded/opaque paths, management/account/order/confirmation/checkout paths and unknown or sensitive query parameters. Reviewed tracking parameters are stripped. Known public map search parameters are retained. No network fetching or redirect resolution occurs. Official sites currently accept explicit hotel/rooms/accommodation/location/about paths; unrecognized property patterns must be reviewed before extending the allowlist. Client and PostgreSQL policy share regression vectors.

## Verification and handoff (2026-12-29, local only)

| Command / check | Exact result |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npm test` | 113 passed, 0 failed, 0 skipped (Node's default isolation reports test files) |
| `node --experimental-strip-types --test --test-isolation=none features/travel-mates/model.test.ts features/travel-mates/url-policy.test.ts` | 9 passed, 0 failed, 0 skipped |
| `sg docker -c 'node scripts/local/test-db-real.mjs shared-bookings travel-mates'` | PostgreSQL 17: 25 passed, 0 failed, 0 skipped; 08 shared-bookings suite 9, unchanged 06 travel-mates suite 16 |
| `node --experimental-strip-types --test --test-isolation=none scripts/prod/upgrade.test.mjs scripts/local/test-db-real.test.mjs` | 19 passed, 0 failed, 0 skipped; manifest sealed/ordered |
| ESLint on changed TS/TSX/MJS and `git diff --check` | exit 0, no diagnostics |
| Offline UI harness at 390×844 and 1280×900 | PASS: three themes, 44px controls, no horizontal overflow, claim cancel/confirm, ambiguous paste selection, account switch, creation preview/cancel, tidy preview/cancel/confirm/empty retry; all external requests blocked |
| `npm run build` | exit 0, compiled and prerendered 19/19 pages with synthetic loopback Supabase values and a private dependency copy |

Build environment: this worktree's ignored node_modules is a symlink into another checkout. Direct Turbopack failed to resolve Next outside its workspace; an initial webpack fallback also failed in TypeScript CLI config parsing. A private copy of the same dependencies inside this worktree resolved this. First prerender required public Supabase values; the successful command used `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` and a synthetic non-secret anon value. The original dependency symlink was restored. No application configuration, dependencies, lockfile, production data/auth, OAuth/grant code, or deployment changed.

Offline Chromium uses the existing local library/font setup:

```sh
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=/home/frank/.local/share/trip-record-pwlibs/fonts.conf node scripts/local/test-travel-mates-ui.mjs
```

Synthetic screenshots: [390px after tidy](shots/shared-bookings/tidied-mobile-390.png), [1280px](shots/shared-bookings/desktop-1280.png), plus sky/postcard/aurora mobile images in the same directory. Inspected the mobile and desktop captures. The harness uses actual components with a synthetic transport; real Google login, invites from real friends, and external ChatGPT/Claude clients are not live-tested here.

08 suite proves App and AI each create two flights + one lodging → exactly three linked items; source updates deduplicate and preserve status/assignee; no private fields in summaries/history; six-of-seven legacy participant shape installs without manufactured participants; accessible member vs stranger/private-trip refusal; tidy stale preview, atomic confirm, identical retry and empty retry; lodging URL stays pending; linked property URL proposals cancel/confirm/undo; planner remains a marker; PG17 independent backend race yields exactly one 40001 conflict; source delete cancels item; rollback/reapply preserves sources and shared rows. Explicitly cancelled bookings are represented through the shared status field; source flights/stays have no cancellation-status column. Private wallet status is never used to infer shared booking status.

Files: 08 SQL/rollback and manifest; travel-mates model/URL policy, API, panel, form and tests; WalletPage removes the extra share button; offline harness and synthetic fixtures; this document and screenshots. No A/B/C owned files changed. Existing public RPC signatures remain unchanged; only two new public tidy RPCs are added.

Local step commits before the UI/report commit: `5acf4ae` inventory, `23e4355` source links/legacy access, `5a5e1a6` property URL proposal compatibility. Final UI/report commit is recorded in Git history and the task response. No push or deploy.
