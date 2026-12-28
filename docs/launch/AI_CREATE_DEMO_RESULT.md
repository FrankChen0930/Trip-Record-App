# AI create disposable p 驗收結果

2026-12-29 · branch `feat/ai-create` · 起點 `31ae6ea`。

Demo 在全新 p 上執行；每次有效 demo 前先 teardown 再 up，結尾 teardown 成功（`PASS LOCAL_PERF_TEARDOWN_P_ONLY`）。首次 teardown 因 p 目錄不存在回 `LOCAL_FAILED`，確認 p 容器不存在後才建立全新 p。沒有修改 C／port 3000，也沒有操作其他既有 Docker 物件或執行 prune。

Demo 先將 disposable p 的 `app_import.state.enabled=false` 並斷言，再安裝 01–05；四種新提案在 Import disabled 下完成。未發現需修改 lib/、app/ 或 SQL 04／05 的產品錯誤，SQL 01–03 未變更。錯誤診斷保留步驟與去敏訊息；涵蓋實際已知 secrets、PostgreSQL URL、URL 參數及未標記的長 opaque values。DB runner 改為單一 disposable server，避免三個 worker 同時佔用記憶體。

最終 demo 命令（exit 0），25 PASS、0 FAIL：

```sh
sg docker -c 'node --experimental-strip-types --no-warnings scripts/ai-connect/create-demo.mjs --layer p'
```

```text
PASS AI Import disabled before SQL 01–05
PASS install SQL 01–05 with AI Import disabled
PASS test-only loopback route harness; real local Supabase Auth
PASS PostgREST cache ready and discovery capabilities
PASS DCR -> authorize preview -> accessible + future consent -> token
PASS second client: explicit-trip consent -> token
PASS create_trip: pending only; 2 flights + tentative 4-night lodging
PASS App confirm API as user with chosen group; one trip transaction
PASS partial authorization: nested flights and lodging require their own scopes
PASS cross-account proposal read and confirm refused
PASS changed group choice; concurrent App confirms return one trip and receipt
PASS list_trips: auto-include sees new trip; explicit client does not
PASS get_itinerary: Day 1 + Day 5 local flight times and IANA timezones
PASS 4 nights tentative; travelers did not become members; zero expenses
PASS same requestId/content replays proposal and receipt; changed content refused
PASS add_flight: Import disabled; pending, App confirm, exact replay, one write
PASS add_lodging: Import disabled; pending, App confirm, exact replay, one write
PASS add_expense: Import disabled; pending, App confirm, exact replay, one write
PASS prepare pending proposal before revocation
PASS refresh token cannot widen consented scopes
PASS revoke auto-include client; explicit client still works
PASS revoked connection cannot read or confirm its pending proposal
PASS zero-trip second real Auth user can consent create_trip and list_trips = []
PASS AI Import remains disabled
PASS close harness and remove disposable broker
```

跨帳號、hash／群組錯誤、未選付款分帳與撤權的拒絕測試會輸出固定 `AI_CONNECT_PROPOSAL_READ_FAILED`，HTTP 拒絕狀態均符合預期。

| 驗證 | 實際結果 |
| --- | --- |
| `npm test` | exit 0；105 pass、0 fail、0 skip（預設 runner 的檔案層級計數） |
| `npm run typecheck` | exit 0；無 TypeScript 錯誤 |
| `node --experimental-strip-types --test --test-isolation=none tests/db/ai-*.test.mjs` | exit 0；68 tests、64 pass、0 fail、4 skip |
| `node --test --test-isolation=none scripts/local/test-db-real.test.mjs scripts/ai-connect/demo-errors.test.mjs` | exit 0；7 pass、0 fail、0 skip（含 2 項去敏回歸測試） |
| 無效參數診斷探測（未存取 p） | 預期 exit 1；`FAIL guard disposable p` 加 assertion 訊息，無 stack |

PGlite 的 4 個 skip 都是 PostgreSQL 多 backend 競爭測試；下列實際 PG17 執行沒有 skip。

```sh
sg docker -c 'node scripts/local/test-db-real.mjs ai-create ai-production ai-ops-draft'
```

exit 0：

```text
PASS ai-create.test.mjs pass=21 fail=0 skip=0 reviewed_proofs=0 coverage=not_applicable_or_original_by_design
PG17_AI_CREATE_TWO_BACKENDS_ONE_EXECUTION
PASS ai-ops-draft.test.mjs pass=10 fail=0 skip=0 reviewed_proofs=0 coverage=not_applicable_or_original_by_design
PG17_TWO_BACKENDS_BLOCKED_LAST_SLOT_AND_EXACT_REPLAY
PASS ai-production-legacy.test.mjs pass=6 fail=0 skip=0 reviewed_proofs=0 coverage=not_applicable_or_original_by_design
PASS ai-production.test.mjs pass=12 fail=0 skip=0 reviewed_proofs=0 coverage=not_applicable_or_original_by_design
PASS REAL_POSTGRES_17 pass=49 fail=0 skip=0
```

Migration 仍為 01→02→03→04→05；既有回退為 05→04→03→02→01。本次沒有新增 migration，沒有部署或更改正式旗標。部署前仍須本人核准，並驗證 Google 登入返回、Next 瀏覽器及兩個真實 OAuth 平台。
