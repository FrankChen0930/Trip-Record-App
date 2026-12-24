# Phase 0 testing guide

All browser smoke results are **MOCK BACKEND**, not real service verification.
No production Supabase, Google, R2, OAuth, OSM or OSRM connection is authorized.
No product code, database policies or deployments are changed by this harness.

| Layer | Command | Proves | Does NOT prove |
|---|---|---|---|
| TypeScript | `npm run typecheck` | Product source type compatibility | E2E source types, runtime correctness |
| Unit | `npm test` | Existing pure function contracts | Browser rendering or remote services |
| DB / PGlite | `npm run test:db` | Inferred schema and synthetic relationships in memory | GoTrue, PostgREST, grants, RLS isolation or real PostgreSQL compatibility |
| MOCK BACKEND browser | `npm run test:e2e` | UI behavior and request payloads against deterministic seed responses | Actual persistence, transactions, RLS, OAuth, realtime, CORS, costs or service availability |
| Local Supabase data integration | `npm run test:e2e:local` | Feature `api.ts` reads against separately seeded local stack, when available | Production or end-to-end auth/storage verification |

Dependencies and Chromium headless shell are already installed. Do not run npm
install for this task. Chromium needs `LD_LIBRARY_PATH` set to
`/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu`;
`playwright.config.ts` sets it for browser launches. The iPhone 14 profile uses
**Chromium emulation**, not WebKit. Pixel 7 is Chromium emulation too. Emulated
mobile results do not replace physical iOS/Android device checks.

## Isolation and fixtures

`start-e2e-server.mjs` copies an explicit source allowlist to a fresh temporary
directory; no real `.env*` files, `.git`, `.next`, or user tooling directories are
copied. The only environment template copied is the tracked, empty `.env.example`
name catalogue. No real dotenv files are read. Node modules are linked from the
existing installation. Next runs **only through `with-isolated-env.mjs`**, with all
catalogued secrets blank/overridden and Supabase fixed to `127.0.0.1:54321`.
The wrapper itself remains unchanged. An ephemeral loopback port is selected for
Next, and an existing server is never reused. Temporary server files are removed
on normal shutdown; abrupt process termination may leave `/tmp/trip-record-e2e-*`.

Next's test font response hook supplies a local-only font-face; server fetches
outside localhost/127.0.0.1 fail closed. This avoids Google font downloads without
changing product files. Google typography is not verified; without installed CJK
fonts this headless environment can render Chinese glyphs as boxes. Every browser page request goes through `page.route('**/*')`
and a context-wide guard; any hostname besides exactly `localhost`/`127.0.0.1` is
aborted. WebSockets are closed, service workers blocked, Google/Places proxy
handlers intercepted. Unknown loopback Supabase paths are aborted rather than
passed to any running local stack. Original/thumbnail media use synthetic PNGs;
R2 presign and PUT use an isolated loopback object mock. No real image is uploaded.
This is a test harness boundary, not an OS firewall for arbitrary future server code.

`tests/e2e/seed.ts` parses the checked-in `supabase/seed.sql` directly, including
UUIDs, arrays and JSONB. Unsupported fixture tokens fail closed. Each test gets
fresh mutable tables and a write ledger. Basic PostgREST `eq`, `in`, null filters,
ordering, projection, offset/limit, single-row and HEAD count are supported;
unknown tables/filters fail. It does not implement joins, full SQL semantics,
constraints, authorization, transactions or realtime. UI identity is the legacy
`my_member_id` localStorage value, with no authenticated Supabase session.

## Coverage and interpretation

The suite covers member identities and trip filtering, logged-out login entry,
trip create/edit payloads, bucket creation, itinerary edit/mouse drag,
bucket-to-itinerary insert+delete, accommodation display, memo/todo updates,
expense creation/editing, seeded settlement, CSV preview (no import writes), photo
index/Day 0 album, image compression + mocked object upload and theme switching.
Mobile projects repeat key pages and CRUD; mouse drag is desktop-only and mobile
touch dragging remains unverified. Map tiles/routes and external links are not
visual or connectivity checks. Synthetic expense amounts carry no currency claim.

Tests use explicit expected failures for the following audit issues. Their
assertions express the desired behavior; the suite must report an unexpected pass
if a later product change fixes the issue. Setup/render assertions precede the
expected-failure marker so unrelated setup failures remain ordinary failures.

- **Known Issue P0-1**: UI trip filter is not authorization. Circle Alpha must not
  access Circle Beta by direct URL/API. Mock models the audit's RLS-off behavior;
  expected failures do not discover or verify any production policy.
- **Known Issue P2-4**: entire mobile photo upload bar must sit above BottomTabs.
  The bounding-box assertion tests non-overlap, independent of which layer has
  higher z-index. Both controls must remain usable.
- **Known Issue P0-B1** (new browser baseline finding): mobile home hides its
  sidebar button at widths <=768px and BottomTabs has no theme entry. Functional
  mobile theme switching is tested via the existing members-page menu; a separate
  expected failure retains the home navigation expectation.
- **Known Issue P2-5**: circle member's personal memo tab should exist. The old
  `trip_members.trip_id` query produces the inferred schema's missing-column
  error; mock must not invent that column to hide the defect.

Audit references: [sections 7, 11, 12](../../../audit-2026-12-24/TRIP_RECORD_PROJECT_AUDIT.md).
The audit lives beside this repository; see the original task's absolute path if
this relative link is unavailable in another checkout.

## Local Supabase integration

No Docker/local stack is available on this machine. Tests probe only
`http://127.0.0.1:54321/auth/v1/health` with a short timeout and auto-skip with an
explicit reason if unreachable. They do not start Docker, reset or seed a DB, run
migrations or enable RLS. When an operator separately prepares the documented local
stack and synthetic seed, supply its **local-only** `E2E_LOCAL_ANON_KEY` in the
command environment. Tests never load dotenv files and hard-code the loopback
endpoint. A missing local key also skips clearly. The wrapper placeholder is
intentionally not accepted as a real local stack authentication key. Local tests
are read-only feature API calls; the three browser project labels repeat those
Node data tests, not browser or mobile integration checks.

## Artifacts and verification

Retries are zero. Traces and screenshots are configured only for failures; no
video or HTML report is generated. In this Playwright version, failures matching
`test.fail()` are expected outcomes, so their JSON errors/error-context files are
retained but no trace or screenshot is retained. JSON results are in ignored
`test-results/mock-results.json` or `test-results/local-results.json`. Separate
mock/local artifact subdirectories preserve the two layer reports.
Use `npm run test:e2e:clean` to remove only fixed allowlisted artifact directories.
The tracked `BASELINE_RESULTS.md` records actual runs and limitations.
