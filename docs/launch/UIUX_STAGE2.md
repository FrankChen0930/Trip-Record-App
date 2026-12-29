# UI/UX Stage 2 — trip, bookings and travel mates

Implementation worktree: `feat/uiux-simplify`, based on `920385d` (Stage 1 evidence), UI baseline `d449e70`. The summary worker's 09 SQL and tidy v2 transaction changes are now integrated in `33e72ad`; the subsequent UI acceptance fixes do not edit SQL. No production settings or b/c/p services are targets.

## Implemented navigation

- Trip home: cover + linked mates/count (including an explicit empty entry), quick actions, Today, date strip, timeline/map. Removed the whole collaboration block and date-scoped shared panel; removed the redundant add row between dates and timeline. Predeparture Today uses a compact layout; the travel Today retains its existing timezone, next stop, tickets, accommodation and transport.
- `/trip/[id]/mates`: roster, primary planner, assignment links, organizer-only invitation/revocation and member management. Existing organizer permission and session/CAS boundaries remain in force. A generated one-time link hides when its invitation is revoked or used. Trip settings retains lifecycle/visibility and links to this page for people/invitations.
- Wallet: source identity is `(trip, kind, source_id)`, never the display name. Original booking presentation and shared assignment/status live in the same card; source-less items remain available here. Referenced personal ticket actions move inside the original booking. Personal ticket cards stay first, so the ticket opening path stays short. Booking creation, standalone shared creation and occupancy/cost tools use disclosures.
- Tidy is mounted only in wallet. Its separate account/trip-scoped preview query renders loading, positive N, and an explicit failure/retry. Local completion refreshes shared data and pending preview so the entry disappears. The integrated confirmation uses only the v2 snapshot token and preserves committed receipts, uncertain-outcome replay and failed-reload handling.
- `/trip/[id]/activity`: existing shared history with source, timestamp, actor, differences and original per-change undo/conflict checks. Changes with the same actor/origin/server transaction timestamp share a presentation group; IDs and undo checks remain separate. The current read contract does not expose a universal operation ID or every domain's operation stream.
- `/trip/[id]/data`: spreadsheet import, existing JSON/receipt/undo availability, recycle/versions. Normal navigation no longer offers AI paste/prompt-copy/manual conversation round trips. `/settings` owns account appearance and the AI connection link. Required protocol/confirmation routes are retained.
- Shared data/tool lifecycle: a small `MatesProvider` owns one query observer/poll across a trip layout. WebMCP installation runs only on trip home and cleans up on trip/account/route/unmount/pagehide. No hidden UI panel keeps tools alive.
- Explicit return controls preserve account-scoped date/scroll state. Old `#shared-…` links redirect to their shared item in wallet. Wallet hashes focus the corresponding booking once rather than stealing focus on each poll.
- Expense entry prioritizes amount, description, payer and split. Classification/type are disclosed, retaining custom/planned values when editing. Amount/description are required. Existing theme tokens/components, native keyboard controls and dialog focus handling are reused.
- A trip deletion rejected by the existing FK now explains that related data remains and the trip was retained. Direct deletion of a freshly created trip is still blocked by `trip_participants_trip_id_fkey`; fixing that transaction needs a separately reviewed DB change, which is outside this branch's SQL scope. The browser test records the error as a known blocked action, not a successful deletion.
- Home no longer adds a second floating back-to-top control over card edit/delete actions. Its existing create action remains available.
- Private detail rendering is restricted to the current owner's rows. Existing private authorization data is preserved; the public shared cards do not receive private codes. Codes still require an explicit reveal.

## Verification and evidence

Final commands, browser counts, costs and outstanding limitations are recorded in the external handoff `~/trip-record-handoffs/uiux-simplify/run-20261230/RESULT.md`. Baseline files are retained in `before/`; the same 40 names plus 6 focused booking/bottom-padding shots are produced in `after/`, with the original 16 operation measurements. See `UIUX_ACCEPTANCE_FIXES.md` for the latest fixes and reruns. `scripts/local/uiux-evidence.mjs` joins those measurements into the audit CSV and builds ten small comparisons.

Browser commands (u only):

```sh
sg docker -c 'LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=/home/frank/.local/share/trip-record-pwlibs/fonts.conf node scripts/local/uiux-after.mjs'
sg docker -c 'LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=/home/frank/.local/share/trip-record-pwlibs/fonts.conf node scripts/local/uiux-smoke.mjs /home/frank/trip-record-handoffs/uiux-simplify/run-20261230/smoke/390-sky matrix 390 sky'
# Run after the measurement script's final synthetic reset:
sg docker -c 'LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=/home/frank/.local/share/trip-record-pwlibs/fonts.conf node scripts/local/uiux-smoke.mjs /home/frank/trip-record-handoffs/uiux-simplify/run-20261230/deep/390 deep 390'
sg docker -c 'LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=/home/frank/.local/share/trip-record-pwlibs/fonts.conf node scripts/local/uiux-invite.mjs /home/frank/trip-record-handoffs/uiux-simplify/run-20261230/invite'
sg docker -c 'LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=/home/frank/.local/share/trip-record-pwlibs/fonts.conf node scripts/local/uiux-smoke.mjs /home/frank/trip-record-handoffs/uiux-simplify/run-20261230/smoke/home-refresh home'
node scripts/local/uiux-evidence.mjs
node scripts/local/uiux-results.mjs
```

Run each width/theme combination in its own short process (360/390/430/1440 × sky/postcard/aurora); the long combined runner received SIGTERM before completion. Run deep acceptance separately for 390 and 1440. Freeze sources and run browser processes serially: concurrent dev navigation also produced a full-reload/chunk interruption; successful final deep runs were serial. Each successful case writes a complete JSON result, so an interrupted batch is not counted as a pass. The `home` mode rechecks the last home change across all twelve width/theme combinations.

Loading/error/empty/long-copy UI checks use explicit transport gates and are identified separately from real u mutations. External network requests are blocked in browser evidence. Real external OAuth, hosted Sites/Claude/ChatGPT connections, online maps and production data are not implied by local protocol tests.

Deep acceptance adds exact Trip B `travel_timeline_refs` as a test fixture, matching the existing original-booking reference contract. This exercises fixed-row deduplication and return links; the baseline/after cost capture and normal reset keep their original fixture. Newly created empty test trips are cleaned up by exact ID plus their unique synthetic name when the existing FK prevents UI deletion. No general trip cleanup or cascade is added to the product.

`uiux-invite.mjs` checks both viewport sizes with a real single-use invitation: password-only local login is rejected by the existing Google gate, then an exact temporary synthetic Google identity fixture (as in the PG17 tests) permits acceptance and redirects to Trip B. The fixture is removed in `finally`; no external OAuth success is claimed. `uiux-seed.mjs` now deletes only these two fixture trips' invitation receipts/applications before their invitations, so reset also works after actual acceptance.

## Environment repair

The isolated mirror previously included generated `next-env.d.ts` in its source inventory. When it was absent in the checkout, watch sync removed Next's generated mirror file. Generated Next declarations now remain owned by Next; a regression test verifies watch sync preserves them. Launch and build must use different isolation purposes: the u app uses `command`, while the clean build used `e2e-travel`. Running a sandbox build in the app's mirror can reclaim an externally launched PID that the sandbox cannot see. Only the u app launcher was restarted during recovery; the other services were left alone.

The summary worker's 09 and tidy v2 fixes were merged into `feat/uiux-simplify` in `33e72ad`; see `UIUX_SUMMARY_INTEGRATION.md` for the upgrade and integrated PG17 acceptance. Deploy 09 SQL before the app; roll back the app before running the 09 rollback SQL. No production rollout was performed. The subsequent UI acceptance fixes do not modify SQL.

The synthetic candidate seed now uses fixed IDs and distinct creation timestamps. Both widths therefore retain the baseline's coast candidate before the dinner candidate; random UUID tie ordering no longer changes the operation-cost target position.

Next dev also restarted at its memory threshold during broad navigation. Only u now disables server source-map retention and uses a two-page/10-second on-demand cache; the restart guard remains enabled. Other layers and deployment settings do not receive these options. Memory-related interruptions were not counted as acceptance passes.
