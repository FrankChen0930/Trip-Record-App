# Wallet layout hotfix — 2026-12-30

Scope: UI only, `hotfix/wallet-layout`, base `6d3ca66`. Synthetic fixtures only. No production access, push, migration edits, API, MCP, OAuth, AI connect, permission or RLS changes.

## Layout changes

- Shared cards render one full-width BookingCards entry, without nested columns or the 520px cap.
- Standalone booking grids and shared grids use available track width: a 340px minimum, bounded by 100% on phones, and a percentage floor limiting desktop to two columns.
- Airport codes, terminals and times are atomic; route rows wrap. Existing terminal values now appear on source cards as well as summary cards.
- Hotel text children can shrink, wrap at words and use the whole width below artwork in narrow containers. Card and page container queries adjust artwork and gutters. Booking card overflow is visible; the generic Card primitive is unchanged.
- Existing bookings precede a single 新增 menu, then filters/tickets. All four order types and both standalone summary types remain available. The empty 我的票券 section is absent unless a filter is active. Loading/error fallbacks retain the order add menu.
- Assignee, booking status, edit, private detail actions, shared summary, tidy, activity/undo and existing WebMCP integration remain in place.

## Whole-app inventory

Searched all of `app/`, `features/`, `components/` using:

```sh
rg -n 'grid-template-columns:|max-width:|display: flex' app features components --glob '*.css'
rg -n 'minmax\(|max-w-|min-w-|grid-cols-|flex-1' app features components --glob '*.tsx'
```

Initial scan: 272 CSS matching lines and 91 TSX matching lines. Inspected containing rules and JSX, including viewport overrides. These are candidates, not 363 confirmed bugs.

| Location / pattern | Disposition |
| --- | --- |
| `features/travel-mates/mates.css`: auto-fit outer cards + `travel-booking-grid` inside each card | Fixed: outer max two tracks; nested single track, no cap, children min-width:0. |
| `features/travel/travel.css`: viewport two-column BookingCards; 520px child cap | Fixed: track-width layout, full-width single entry, max two tracks. |
| `features/travel/BookingCards.tsx`: hotel art + text flex child; airport token breaking; generic Card clips contents | Fixed locally: shrinking text child, narrow-card stacked artwork, atomic tokens, visible overflow on booking cards. |
| `features/travel-mates/MatesPanel.tsx`: public summary fallback route columns | Fixed: wrapping route and explicit atomic airport/terminal/time spans. |
| `features/plan/plan.css`: `.plan-candidate-head > div` grid inside flex beside a fixed 72px artwork | Fixed low-risk instance: add min-width:0 to the text container; existing title/address presentation stays intact. |
| `features/plan/plan.css`: `.plan-compare-columns` minmax(220px,1fr) inside plan panels | Deferred: compare board has dedicated phone tabs, scrolling and drag layout; needs plan-specific container tests. |
| `features/plan/plan.css`: price row min 80px; five fixed vote tracks; `app/trip/[id]/plan/page.tsx` board min-width:320px | Deferred: numeric controls/drag board use deliberate minimums. Test zoom and board gestures before changing. |
| `features/home/home.css`: `.home-sky` two panels, nested two-column `.home-sky-grid`, three/four-column themed grids, `.home-trip-wide .home-trip-link` 1.1fr/1fr | Deferred: viewport-driven theme layouts may narrow inner text; requires home/theme coverage. Most tracks already use minmax(0,1fr). No confirmed wallet-style cap. |
| `app/ui.css`: four-column `.ui-tiles`; `.ui-panel` and `components/ui/Card.tsx` generic overflow:hidden | Deferred globally: used by artwork, modal and many card types. Wallet overrides clipping locally. Avoid broad changes to media masks. |
| `features/expenses/expense.css`: desktop expense layout with nested stat grids; amount cap 148px/180px; amount input + fixed 112px currency column; settlement min90px | Deferred: currency/numeric formatting and forms need expense-specific fixtures. Text rows already have min-width:0 and wrapping. |
| `features/itinerary/components/today.css`: nested `.today-trip` four tracks; compact ticket labels clip | Deferred: deliberate compact dashboard presentation with phone override. Requires dashboard content and zoom tests. |
| `app/trip/[id]/detail.css`: `.detail-fixed-stop` fixed time/node tracks, `.detail-fixed-route` ellipsis | Deferred: compact FixedTimeline presentation outside wallet; text child already min-width:0. Existing timeline unit cases rerun. |
| `features/management/style.css`: viewport settings/nav grid; four lifecycle steps | Deferred: settings have nested controls and labels; need settings-specific zoom fixtures. Person/participant text already has min-width:0. |
| `features/travel-mates/mates.css`: fields min240px, definition list min5em, `.mates-day-*` scrolling/ellipsis | Deferred: form, proposal and compact day display, separate from full wallet cards. Day display intentionally scrolls. |
| `features/travel/TravelForm.tsx`, `features/destinations/DestinationPanel.tsx`, `features/preferences/PreferencesPanel.tsx`: two-column form fields inside modals/panels | Deferred: control sizing/label wrapping needs form-specific fixtures; no confirmed booking card cap. |
| `features/map/components/PlanMapPanel.tsx`: max360px search form, relative flex child lacks min-width:0; `app/trip/[id]/page.tsx` similar search wrapper | Deferred: map overlay input/results width depends on map controls; inspect input intrinsic sizing in map browser tests. |
| `features/photos/components/photos.css`: nowrap toolbar/link form; `features/records/daily-record.css` fixed avatar/action grid | Reviewed/deferred: link input and upload text already min-width:0; toolbar actions can compete with long titles. Needs title-specific reproduction. |
| `app/places/page.tsx`, `app/members/page.tsx`, suggestion cards, auth status, stable masonry | Reviewed: text children already min-width:0 or grids use zero minima. No clear additional fix. |
| `components/Skeleton.tsx` flex placeholders; avatar, modal, login, lightbox and scene max-width rules | Reviewed: decorative elements or deliberate outer sizing; no user-text nested-width bug identified. |

## Browser evidence

Artifacts: `/home/frank/trip-record-handoffs/wallet-hotfix/run-20261230/`.

Run `scripts/local/wallet-hotfix-shots.mjs --layer p`, using `sg docker -c '...'`. `--stage before --app-root /tmp/wallet-hotfix-base-6d3ca66` runs the same script against a detached base worktree with a node_modules symlink. The temporary worktree is removed after collection.

Each invocation tears down disposable p, starts fresh p, uses unchanged existing local installation SQL and synthetic users/bookings, starts the isolated app at 3200, closes Chromium and stops the app, then tears down p in finally. Layer u / 3300 and C / 3000 are not used. Credentials stay in memory or ignored local runtime directories. No network response mocks; browser external requests are blocked.

Fixture: two flights ZZ101 TPE T1 → ICN T2 and ZZ102 ICN T2 → TPE T1, local timezones, long English hotel name/address, owner + regular mate. Historical rows precede the existing shared booking projection installation, so the real tidy preview and confirmation UI are exercised.

Matrix: owner before tidy, owner after tidy, mate after tidy × widths 360/390/430/768/1024/1280/1440/1920 × all three themes × zoom 100/125/150 = **216 combinations per code version**. Zoom uses CSS viewport `floor(width / zoom)` and `deviceScaleFactor = zoom`. Theme changes dispatch the app's theme event. One browser/page runs at a time.

Per combination: three rendered cards; content >=90% of parent content/track; element scroll widths including shared card controls; atomic airport/time/terminal lines; hotel height <6 line heights and width >40%; route siblings do not overlap; rendered grids <=2 columns; page has no horizontal overflow; empty tickets absent; one add menu; bookings precede add. Non-rendered empty grids are excluded from column counts, and decorative SVG masks are excluded from text-clipping checks.

24 PNGs per code version: 390 and 1440 at 100%, each state/theme; plus 1280 at 150% and 360 at 125%, each state in sky. Full-page screenshots move bottom tabs to static position for evidence; measurements retain the normal navigation.

Additional after-only browser checks open all six add forms; check active/cleared empty filters; assign and undo via activity; toggle booking status and undo via activity; open source booking edit. Existing privacy/API assertions remain intact. Travel tests gain clicks on the consolidated menu after navigation, and the obsolete empty-ticket text assertion becomes an explicit absence assertion after loading finishes, matching requirement 6.

## Verification results

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass, 0 errors. |
| `npx eslint` on all changed TSX/TS/MJS files | Pass, 0 errors / 0 warnings. The three CSS files were also passed to ESLint; this repository has no CSS lint configuration, so ESLint reports three ignored-file warnings. Browser checks verify their computed layout. |
| `npm test` | Pass, 118 test files, 0 failures. |
| `node --experimental-strip-types --test --test-isolation=none features/travel/*.test.ts features/travel-mates/*.test.ts` | Pass, 88 individual cases, 0 failures. Includes MatesPanel, wallet selection/time, booking links and actual FixedTimeline JSX. |
| `sg docker -c 'node scripts/local/test-db-real.mjs shared-bookings mates-tidy-fix travel-mates travel-bookings'` | Pass, real disposable PG17, 47 cases, 0 failures / 0 skipped. Includes independent backend concurrency, revocation, private separation, proposals and undo. |
| Base browser matrix | 216 combinations, 34,128 assertions, 4,173 failed checks, 0 runtime errors. |
| Fixed browser matrix | 216 combinations, 36,432 assertions, **0 failed checks**, 0 runtime errors. All 10 additional functional checks pass. |
| PNG evidence | 24 before + 24 after; total artifact directory approximately 18 MiB including JSON. |

The base failures include 225 card-width failures, 264 split-token failures, 183 hotel height/width failures, 48 excessive-column failures, and repeated overflow/clipping/empty-ticket/menu-order failures. Counts represent individual assertions across the matrix, not distinct defects.

An initial PGlite-only run of shared-bookings passed its ten sequential cases but could not satisfy three explicit real-PG17 assertions. The final PG17 run above passes all thirteen shared-bookings cases. A disposable p lifecycle restart also failed once between evidence runs; a fresh invocation recovered and the final browser run completed its teardown successfully. Neither issue required application, SQL or infrastructure source changes.

### Existing E2E outcome and baseline comparison

Ran `travel.spec.ts` and `finish-wallet.spec.ts` on desktop Chromium and emulated iPhone Chromium, one worker/browser at a time, using a disposable synthetic `e2e-travel` app snapshot at 34620. The temporary `/tmp/wallet-hotfix-e2e.config.mjs` selects only those files and uses the existing `scripts/dev/start-e2e-server.mjs`; no production or local Supabase data is involved.

- Initial full run: 16 cases, 10 pass / 6 fail. Two failures expected the now-hidden empty section. Updating that obsolete structure assertion keeps the API response, private-field absence, and blocked-request assertions unchanged.
- Focused rerun of both changed privacy cases: **2 pass / 0 fail**.
- Final aggregate across the 16 existing cases: **12 pass / 4 pre-existing failures** (two scenarios on desktop and phone). Existing finish-wallet document/code behavior passes all six cases.
- The first remaining scenario expects the linked ticket's `01/16（六） 14:00 首爾` label as a standalone visible element after the ticket has been folded into its source flight. The base already folds it; the hotfix does not change that behavior.
- The second remaining scenario expects the 多幣別結算 region and 缺少匯率 text, but its synthetic expense fixture displays 匯率或預算載入失敗，結算暫停. No expense/API behavior was changed in this hotfix.
- Both remaining scenarios were rerun on the detached **base `6d3ca66`** and failed at the **same selectors and assertions**. The temporary base test copy adapts only the add-menu opening to the base label 新增訂單. Application code stays at base. These assertions are retained; no tests were skipped or weakened to hide the failures.

The base worktree was removed after evidence collection. Final Docker inspection shows no disposable p or PG17 test containers; existing u and C containers remain running. Nothing was pushed or deployed.

### 2026-12-31 chronological ordering follow-up

Shared wallet cards now use the pure client `compareBookingStarts` helper instead of response order. Flights use `summary.dep_local` converted to an absolute instant with `dep_tz`; unzoned or unresolved times retain lexical local ordering. Date-only lodging uses the end of its check-in day (23:59:59); remaining source stays retain their full check_in_local time. Equal starts use flight before lodging, then title/id; missing starts go last. Remaining BookingCards flights/stays share the comparator and a chronological grid; flight connection hints use the sorted flight sequence. No SQL, API, MCP, OAuth or permission changes.

Helper cases cover mixed kinds, missing starts, stable ties, unzoned times and the international date line. The coordinator follow-up adds same-day flight-before-date-only-stay, stay-before-later-day-flight, timed 15:00 check-in between morning/evening flights, and transitivity coverage. A rendered-panel regression fails with the old response order and passes with the fix. Fresh verification: typecheck and changed-file ESLint pass; `npm test` **119 test files pass**; existing travel/mates command **96 cases pass**. The full p-only browser rerun passes **216 combinations / 36,576 assertions / 0 failures / 0 runtime errors**, including **216 chronological-card-order assertions** and all 10 functional checks. Each state (owner before/after tidy and mate) displays **ZZ101 01/16 → lodging 01/16 → ZZ102 01/20**, placing the same-day outbound flight before date-only check-in. Refreshed all 24 `after/` PNGs and `checks-after.json` in the artifact directory above; `before/` evidence is retained. Disposable p teardown passed; u/3300 and C/3000 were not used.

### 2027-01-01 airport geography follow-up

Frontend only. `airports.ts` provides curated Traditional Chinese IATA labels, with trim/uppercase normalization and exactly three ASCII letters. Unknown, malformed or absent codes return an empty city; there is no timezone fallback. Removed the wallet/mates timezone-city helpers. No SQL, API, MCP, OAuth, AI connect, env or permission source changes.

| Call site | Display decision |
| --- | --- |
| `BookingCards` flight endpoints | IATA city (`CJU` 濟州, `PUS` 釜山, `TPE` 台北／桃園, `ICN` 首爾／仁川); unknown code has no city. |
| `BookingCards` lodging check-in/out and transport | Supplied local clocks with 當地時間; raw timezone titles retained. |
| `MatesPanel` standalone flight summary / `presentation` | IATA city at each endpoint; existing local date/time and raw timezone titles retained. Source-backed shared cards use `BookingCards`. Lodging summaries retain dates/address without guessed city. |
| `WalletPage` flight-linked ticket route / generic ticket time | Flight endpoints use IATA; generic ticket timestamps use 當地時間. |
| `FixedTimeline` / `travelTimeLabel` | Flights supply airport codes for IATA labels; lodging uses 當地時間 (date-only summaries keep dates). Raw timezone titles retained. |
| `TodayCard` / `todayTransportLabel` | Flights pass endpoint codes; unknown flight airports have no city. Nonflight transport/ticket clocks and the itinerary date header use 當地時間. Timezone disclosure retains raw IANA zone without a guessed city. Conversion/day selection is unchanged. |
| `DestinationPanel` / remaining `zoneCity` | Retained: its label explicitly names a timezone, e.g. 首爾時間, alongside destination country/currency. No airport uses this helper. |

Regression coverage includes the airport map/normalizer; source `BookingCards`, standalone `MatesPanel`, source/shared `FixedTimeline`, route and Today helpers, unknown airports, and Asia/Seoul lodging. Replaying the source-card tests against the prior component and prior wallet helper fails all three cases at the city assertions; the fixed component passes all three. Existing date, clock, privacy and metadata assertions remain.

The existing travel E2E's standalone linked-ticket expectation `01/16（六） 14:00 首爾` was itself a timezone-derived city. It now expects `01/16（六） 14:00 當地時間`, keeping the exact-text visible-element assertion. The two lodging expectations similarly change to 當地時間, and the TPE/ICN assertions now require the full IATA labels. No other E2E assertions were relaxed.

Fresh verification: typecheck and changed-file ESLint pass (0 errors/warnings); `npm test` **121 test files pass**; travel/mates **112 cases pass**. The final p-only browser run passes **216 combinations / 37,008 assertions / 0 failures / 0 runtime errors**, including **432 IATA airport-label checks**, chronological order, and all **10 functional checks**. Refreshed all **24 after PNGs** and `checks-after.json` at the existing artifact path; before evidence retained. Disposable p teardown passed; Docker inspection shows only existing u/C containers, whose apps/ports were not used.

The first browser attempt caught an import placed before WalletPage's `use client` directive. The directive order was corrected; the full final run above rebuilt the isolated app and passed all combinations.

E2E rerun uses the same `/tmp/wallet-hotfix-e2e.config.mjs`, isolated synthetic `e2e-travel` snapshot at 34620, supplied Playwright library/font env, and one worker/browser. Both complete spec files ran on desktop and iPhone Chromium: **16 cases, 12 pass / 4 fail**. `finish-wallet.spec.ts` passes **6/6**; both remaining scenarios are actually in `travel.spec.ts`.

- Linked ticket: both devices fail at **travel.spec.ts:47**, the same exact-text `getByText(...).toBeVisible()` assertion as the saved detached-base `6d3ca66` result. The only selector-text difference is the required correction from 首爾 to 當地時間. The ticket remains folded into the source flight.
- Settlement: desktop fails at **travel.spec.ts:129**, unchanged `getByRole('region', {name:'多幣別結算'}).toContainText('缺少匯率')`, matching the saved base result. The initial full-run iPhone case instead timed out at line 113 clicking 新增票券 after returning to the wallet. An immediate focused rerun, with **no code/test changes**, reaches and fails at **the same line 129 settlement selector/assertion**. Thus the final focused comparison matches the known baseline; the earlier navigation/menu timeout is recorded rather than hidden. No additional scenario failed in either complete spec file.

Full current results retained at `/tmp/wallet-airports-e2e-full.json` and `/tmp/wallet-airports-e2e.log`; focused iPhone results at `test-results/wallet-hotfix/results.json` and `/tmp/wallet-airports-e2e-mobile-rerun.log`. Comparison uses the previously captured `/tmp/wallet-base-e2e-results.json` and the base comparison documented above; base application code was not changed or rerun in this follow-up. No tests were skipped or retries enabled.
