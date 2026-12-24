# Phase 0 browser baseline results

Recorded 2026-12-24, branch `feat/korea-upgrade-phase-0`.
**MOCK BACKEND — not real service verification.** Node v24.19.0, Playwright
1.66.1, installed Chromium headless shell; one worker, zero retries. Next dev
started successfully from a dotenv-free temporary snapshot through the isolated
wrapper, with offline font responses and loopback-only browser traffic.

Final full command: `npm run test:e2e`

- Started (UTC): 2026-12-24T14:22:57.395Z
- Duration: 280.22 seconds
- 66 project cases, 22 unique cases across 7 specs.
- Pass/fail/expected failure/skipped below are computed from each final result
  and its expectedStatus, not inferred from Playwright's console word “passed”.

| Project | Pass | Fail | Fail-expected | Skipped |
|---|---:|---:|---:|---:|
| desktop-chromium | 17 | 0 | 3 | 2 |
| mobile-pixel | 16 | 0 | 5 | 1 |
| mobile-iphone | 16 | 0 | 5 | 1 |
| **Total MOCK BACKEND** | 49 | 0 | 13 | 4 |

| Spec / project | Pass | Fail | Fail-expected | Skipped |
|---|---:|---:|---:|---:|
| detail.spec.ts / desktop-chromium | 3 | 0 | 0 | 1 |
| detail.spec.ts / mobile-pixel | 3 | 0 | 1 | 0 |
| detail.spec.ts / mobile-iphone | 3 | 0 | 1 | 0 |
| identity.spec.ts / desktop-chromium | 5 | 0 | 0 | 0 |
| identity.spec.ts / mobile-pixel | 5 | 0 | 0 | 0 |
| identity.spec.ts / mobile-iphone | 5 | 0 | 0 | 0 |
| isolation.spec.ts / desktop-chromium | 1 | 0 | 2 | 0 |
| isolation.spec.ts / mobile-pixel | 1 | 0 | 2 | 0 |
| isolation.spec.ts / mobile-iphone | 1 | 0 | 2 | 0 |
| memo-expenses.spec.ts / desktop-chromium | 3 | 0 | 1 | 0 |
| memo-expenses.spec.ts / mobile-pixel | 3 | 0 | 1 | 0 |
| memo-expenses.spec.ts / mobile-iphone | 3 | 0 | 1 | 0 |
| photos.spec.ts / desktop-chromium | 2 | 0 | 0 | 1 |
| photos.spec.ts / mobile-pixel | 2 | 0 | 1 | 0 |
| photos.spec.ts / mobile-iphone | 2 | 0 | 1 | 0 |
| plan.spec.ts / desktop-chromium | 2 | 0 | 0 | 0 |
| plan.spec.ts / mobile-pixel | 1 | 0 | 0 | 1 |
| plan.spec.ts / mobile-iphone | 1 | 0 | 0 | 1 |
| trips.spec.ts / desktop-chromium | 1 | 0 | 0 | 0 |
| trips.spec.ts / mobile-pixel | 1 | 0 | 0 | 0 |
| trips.spec.ts / mobile-iphone | 1 | 0 | 0 | 0 |

## Test inventory

| Spec | Unique cases / assertions |
|---|---|
| identity.spec.ts | 5: admin, Alpha, Beta, shared member identities + circle-filtered trips, members and groups; logged-out identity prompt and login entry |
| trips.spec.ts | 1: create dates/group/name, POST payload, edit name, PATCH payload and visible result |
| detail.spec.ts | 4: detail/day selection/ticket count/accommodation times, two-row CSV preview without POST, all themes + localStorage, mobile home sidebar expectation |
| plan.spec.ts | 2: create bucket + edit itinerary time; drag bucket to Day 1 07:30 (POST then DELETE) and move inserted item to 08:00 (PATCH + rendered time) |
| memo-expenses.spec.ts | 4: memo create/content PATCH/todo toggle, expense create/edit payload, exact seeded $300 debt + fully repaid custom split, personal memo tab expectation |
| photos.spec.ts | 3: mock photo index + synthetic PNG upload/compression/presign/two object PUTs + index POST, past Day 0 album without upload controls, mobile upload/navigation non-overlap |
| isolation.spec.ts | 3: cross-circle URL denial expectation, mock API no-data expectation, external fetch abort + seed reset |

## Expected failures and skipped browser cases

- **Known Issue P0-1**: 6 expected failures (direct URL and mock API, all three
  projects). The home UI filter passes for each identity; it is not a security
  boundary. Mock deliberately models the audit's RLS-off assumption; no real
  service or production policy was tested.
- **Known Issue P2-5**: 3 expected failures (personal memo tab). The mock returns
  the inferred schema's missing-column error for legacy trip_members.trip_id.
- **Known Issue P2-4**: 2 expected failures (Pixel/iPhone): the photo upload bar
  overlaps BottomTabs. The assertion requires the entire bar to sit above tabs,
  regardless of z-index.
- **Known Issue P0-B1** (new baseline identifier, not an assigned audit severity):
  2 expected failures. At mobile widths the home sidebar button is hidden by
  .sidebar-hamburger CSS, while BottomTabs has no theme entry. Functional theme
  switching passes via the existing members-page menu; the separate home-entry
  expectation remains failing.
- Desktop skips 2 mobile-only geometry/navigation expectations. Each mobile
  project skips the one desktop mouse drag case; mobile plan create/edit passes,
  but touch dragging remains unverified.

No product fix was made. Expected-failure assertions still express desired
behavior and an unexpected pass fails the suite.

## Real local Supabase layer

Command: `npm run test:e2e:local`

Started (UTC): 2026-12-24T14:24:45.006Z; duration 1.78 seconds.

| data-layer.spec.ts project | Pass | Fail | Fail-expected | Skipped |
|---|---:|---:|---:|---:|
| desktop-chromium | 0 | 0 | 0 | 3 |
| mobile-pixel | 0 | 0 | 0 | 3 |
| mobile-iphone | 0 | 0 | 0 | 3 |
| **Total local Supabase** | 0 | 0 | 0 | 9 |

All 9 skip annotations state: “LOCAL SUPABASE SKIPPED:
http://127.0.0.1:54321 unreachable; Docker/local stack unavailable”. The three
written integration tests cover tripsApi.get, planApi bucket/accommodation reads,
and expensesApi custom split/repayment reads. Project labels repeat Node data
tests; no browser is launched for these specs. No local DB, migrations, Auth,
Storage or RLS integration was verified.

## Other actual checks

| Command / check | Result |
|---|---|
| npm run typecheck | PASS, exit 0, zero diagnostics |
| npm test | PASS, exit 0; 73 passed, 0 failed, 0 skipped |
| npx --offline eslint playwright.config.ts tests/e2e tests/e2e-local scripts/dev/start-e2e-server.mjs scripts/dev/clean-test-artifacts.mjs | PASS, exit 0, zero diagnostics |
| E2E-only tsc with temporary config extending project tsconfig and explicit installed @types root | PASS, exit 0, zero diagnostics |
| npm run test:e2e:clean | PASS, exit 0; removed only allowlisted artifact directories before final run |
| git diff --check / new launcher syntax checks | PASS |

The existing .gitignore already excludes test-results, playwright-report and
blob-report; no ignore change was needed. No npm install, product source edit,
real dotenv read, production data request, migration, RLS change, deployment,
Git commit or push was performed. Existing untracked user tooling was preserved.

## Limits and troubleshooting

Earlier harness runs exposed an invalid offline font response, CommonJS import.meta
and color-formatted ephemeral port parsing; these harness errors were corrected.
The first full 60-case run had 3 ordinary failures (one stale/incorrect drag
locator sequence and two mobile home theme-entry attempts). Drag target coordinates
are now re-read after activation and the card locator includes its accessible
location icon. The home-entry bug is retained as P0-B1; functional mobile theme
switching uses the members-page menu. No assertion was relaxed to accept incorrect
product data or geometry.

Physical devices, WebKit, real OAuth, service CORS, real object storage, realtime,
map rendering/routing, remote availability and production security remain
unverified. Typography is not a visual acceptance baseline: Google font requests
are mocked and unavailable CJK system fonts can show square glyphs in headless
Chromium. No build, DB/PGlite or scripts suite run is claimed for this browser task.
See [testing guide](TESTING_GUIDE.md) for boundaries and rerun instructions.

## Files changed

Modified `package.json` only to add `test:e2e`, `test:e2e:local` and `test:e2e:clean`.

Created:

- `playwright.config.ts`.
- `scripts/dev/start-e2e-server.mjs`, `scripts/dev/clean-test-artifacts.mjs`.
- `tests/e2e/mock.ts`, `tests/e2e/seed.ts`.
- `tests/e2e/identity.spec.ts`, `trips.spec.ts`, `detail.spec.ts`, `plan.spec.ts`,
  `memo-expenses.spec.ts`, `photos.spec.ts`, `isolation.spec.ts`.
- `tests/e2e/fixtures/itinerary.csv`, `tests/e2e/fixtures/photo.png` (synthetic).
- `tests/e2e-local/data-layer.spec.ts`.
- `docs/testing/TESTING_GUIDE.md`, `docs/testing/BASELINE_RESULTS.md`.

## 2026-12-24 — Phase 1.1 project health

Branch `feat/korea-upgrade-phase-1`，基準 HEAD `6b55011`，所有修改留本機未提交。
本節新增結果，以上 Phase 0 原始基準保留。**MOCK BACKEND，非正式服務或真機驗證。**

Next／eslint-config-next **16.1.6 → 16.5.3**；SheetJS **0.18.5 → 官方 CDN 0.20.3**；
ESLint **9.39.4 → 9.39.5**；React／React DOM 維持 **19.2.3**。
Node 24.19.0、Playwright 1.66.1、Chromium；單一 worker、zero retries。

| command | Exit | 實際結果 | Phase 0 比較 |
|---|---:|---|---|
| `npm run typecheck` | 0 | 零診斷 | 保持 PASS |
| `npx eslint .` | 0 | 0 errors／6 no-img-element warnings；0 eslint-disable | 產品 33 errors／8 warnings → 0／6；忽略 tooling |
| `npm test` | 0 | 81 pass／0 fail／0 skip | 73 → 81 |
| `npm run test:db` | 0 | 8 pass／0 fail／0 skip | 保持 8；in-memory inferred schema |
| `npm run test:scripts` | 0 | 17 pass／0 fail／0 skip | 保持 17 |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e` | 0 | 90：80 pass／6 expected／4 skip／0 unexpected | Phase 0 66：49 pass／13 expected／4 skip |
| `npm run test:e2e:clean` | 0 | 最終統計後已清理 | 僅本 checkout artifacts／hashed snapshot |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | 0 | Turbopack compile、TypeScript、15/15 prerender 通過 | 保持 PASS；離線字型／dotenv-free allowlist snapshot |
| `npm audit --omit=dev` | 0 | found 0 vulnerabilities | 9 → 0 |
| `npm audit` | 0 | found 0 vulnerabilities | 25 → 0 |

最終 run：UTC 2026-12-24T15:42:13.262Z 開始，374.204 秒，30 unique／90 project cases。
Playwright console 的 86 passed 包含六個 expected failures；按 expectedStatus／最後 status 分類如下：

| 專案 | Pass | 非預期失敗 | 預期失敗 | Skip |
|---|---:|---:|---:|---:|
| desktop-chromium | 26 | 0 | 2 | 2 |
| mobile-pixel | 27 | 0 | 2 | 1 |
| mobile-iphone | 27 | 0 | 2 | 1 |
| **Total** | **80** | **0** | **6** | **4** |


P2-4（手機照片列非重疊）、P2-5（個人成員 memo tab）、KI-N1／舊 P0-B1
（手機首頁側欄可開啟並切換主題）已改正常斷言。P0-1 的六個 expected failures 保留。
新增 plan 三來源 query error→retry、memo group-members／memo query error→retry、
XLSX／BIFF XLS 預覽，以及定位搜尋初始化／人工修改回歸。新增單元測試 8 項
（plan response 錯誤 4、試算表格式 4），沒有移除既有測試。

測試副本關閉 Next 16.5 的 React debug WebSocket channel，讓封鎖 WS 的原有 harness
仍可 hydration；外部網路 guards 保持。暫存前綴改為 checkout hash，清理不影響其他 worktree。
build 使用既有 node_modules 的本機複本與靜態三 URL 字型 mock，沒有透過 Google 下載字型，
也沒有在含真實 dotenv 的原 checkout 執行 Next build。產品字型與 next.config 未修改。

逐筆公告、override 相容性、45 檔變更清單、回復與限制見
[Batch 1.1 health](../phases/phase-1/BATCH_1_1_HEALTH.md)；解析器決策見
[ADR-0006](../adr/ADR-0006-spreadsheet-parser.md)。Docker／local Supabase、真機／WebKit、
正式 Auth／RLS／Realtime／CORS／備份還原仍未驗。Artifacts 在最後統計後依 allowlist 清理。

穩定性限制 KI-N7：Pixel 支出新增／編輯案例有一次逾時；置中後的本輪案例仍耗 44.5s（原 timeout 45s），不宣稱已根治。全部斷言、正常 click 與 zero retries 保留。
