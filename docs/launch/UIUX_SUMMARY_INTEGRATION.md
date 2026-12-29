# UI/UX summary integration — 2026-12-30

Integration branch: `feat/uiux-simplify`. Merged local `feat/uiux-summary`
(`c44b883`, `3ffb264`) using `git merge --no-ff feat/uiux-summary`.

The conflict resolution retains wallet-only tidy, the wallet/mates/activity
presentation split, source booking identity and hash focus, and the shared
MatesProvider query/WebMCP lifecycle. Tidy now uses `app_mates_tidy_preview_v2`
and confirms only its server snapshot token. Its committed receipt produces
`已整理 2 班航班、1 間住宿`; a failed subsequent read produces
`已儲存，重新載入失敗` with reload only. Unknown outcomes retain the same preview
and request ID; acknowledged rejections expose safe causes and allow
`重新預覽`. The synchronous confirmation guard prevents double submission.

The actual MatesPanel handler harness now renders wallet mode and mocks the
provider separately from the pending-preview query. It verifies that committed
success and failed reload both remove the tidy entry, including the provider's
actual error branch. Error rendering remains checked for all three modes; the
obsolete panel-level WebMCP assertion was removed because registration belongs
to MatesProvider. The existing deep smoke checks real tool registration/cleanup.

## Local u upgrade

`uiux-env up` and `reset` validate the manifest's sealed 01..09 AI steps and
install only pending steps. A separate `uiux-production-plan` receipt preserves
the original base installation plan. Legacy completed u installations represent
01..08; upgrade transactions reuse the existing transaction-body parser,
advisory lock and compare-before-write receipt pattern. The new `restart`
command restarts only the u app, without stopping containers.

The running u upgrade printed exactly `PASS UIUX_INSTALL 09_mates_tidy_fix.sql`.
No 01..08 SQL was reapplied. All existing manifest entries, including every
01..08 hash, equal the pre-merge versions; 09 depends on and follows 08. No
reseal was needed. The volume was preserved and the app restarted on 3300.

## Verification

| Check | Final result |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0; 0 errors, 5 existing no-img-element warnings |
| `npm test` | 117 pass, 0 fail, 0 skip (Node's isolated-file summary) |
| Direct MatesPanel tests | 8 pass, 0 fail |
| Selected local/upgrade/manifest script tests | 32 pass, 0 fail, 0 skip |
| Real PG17, `--layer p` mates-tidy-fix | 9 pass, 0 fail, 0 skip |
| Real PG17, `--layer p` summary-zero | 7 pass, 0 fail, 0 skip |
| Real PG17, `--layer p` shared-bookings | 13 pass, 0 fail, 0 skip |
| Real PG17, `--layer p` unified-ai | 91 pass, 0 fail, 0 skip |
| Real PG17, `--layer p` travel-mates | 16 pass, 0 fail, 0 skip |
| PG17 total | 136 pass, 0 fail, 0 skip; all six required multi-backend markers present |
| Existing smoke, `all 390 sky` | 22 layout checks, deep=1, identity=4, errors=0 |
| Existing smoke, `all 1440 sky` | 22 layout checks, deep=1, identity=4, errors=0 |

The selected script tests are `scripts/local/{uiux-env,test-db-real,perf,local-upgrade}.test.mjs`
and `scripts/prod/upgrade.test.mjs`. The production-named test is offline
manifest/transaction validation, with no production connection.

The PG17 command was:

```sh
node scripts/local/perf-layer.mjs --layer p up
node scripts/local/test-db-real.mjs --layer p mates-tidy-fix summary-zero shared-bookings unified-ai travel-mates
node scripts/local/perf-layer.mjs --layer p teardown
```

The p runner now permits those five exact suites and enforces the existing
nonzero assertions, successful exit, zero skips and independent-backend proofs
for travel-mates/unified-ai. Teardown printed `PASS LOCAL_PERF_TEARDOWN_P_ONLY`.
An earlier default pgtest invocation also passed 136/0/0 and removed its own
throwaway container; it is additional evidence, not the requested p result.
No p app was started on 3200.

Browser runs use the repository's existing local libraries and fonts:

```sh
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
FONTCONFIG_FILE=/home/frank/.local/share/trip-record-pwlibs/fonts.conf
```

Set both variables in the environment of each browser command. Smoke commands:

```sh
node scripts/local/uiux-smoke.mjs /tmp/uiux-integrated-smoke-390 all 390 sky
node scripts/local/uiux-smoke.mjs /tmp/uiux-integrated-smoke-1440 all 1440 sky
node scripts/local/uiux-tidy.mjs
```

Each smoke's `results.json` records `complete: true`, 22 layout checks (21 pages
plus the long-copy wallet check), one deep flow and no page errors. Controlled
transport gates remain limited to the smoke's declared loading/error/empty/
long-copy states. Actual writes use synthetic u data. The smoke also verifies
the existing honest FK-blocked trip-deletion error; it does not count deletion
as successful.

The dedicated tidy acceptance uses real u requests: preview 3 → cancel → DB
still 0 → confirm → exact committed-count message → entry hidden → reload still
3 → claim ZZ101 → return to trip → 更多 → 操作紀錄 → undo → wallet assignee empty.
It also asserts one tidy write, token-only confirmation and zero page errors.

Initial browser launch without the existing library environment failed because
`libnspr4.so` was unavailable. Early incomplete acceptance attempts were not
counted as passes; navigation was corrected to open 更多 from trip home via
返回旅程. Final browser runs use the library environment and corrected route.

Final reset/status and exact tidy acceptance output are recorded below after
completion. Logs are local `/tmp/uiux-{typecheck,lint,test,db-p,integration-scripts}.log`;
smoke evidence is in the two `/tmp/uiux-integrated-smoke-*` directories.

## Final state

The final dedicated browser run exited 0 and printed:

```text
PASS UIUX_TIDY preview=3 cancel=0 confirm=3 message="已整理 2 班航班、1 間住宿" entry=hidden reload=3 token=v2 claim=assigned more/activity/undo=unassigned errors=0
```

`node scripts/local/uiux-env.mjs reset` then exited 0 without reinstalling any
SQL. Final fixtures: A has 2 historical flights + 1 historical stay, 0 shared
items (3 pending); B has 3 shared items and 3 participants. Import is disabled;
PostgreSQL major is 17. The u volume remains preserved. App PID 2451876 serves
3300 with synthetic today `2035-01-10`; `/login` returns HTTP 200. The persisted
production plan contains 01..09. Disposable p containers, volumes and network,
and default pgtest containers, are absent. No b/c lifecycle command, app on
3000/3200, global Docker cleanup, production connection or push was performed.
