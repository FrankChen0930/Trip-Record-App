# 匯入預覽效能缺口（worker P）

本輪只提交應用程式優化，以及供 owner 決定的 SQL 提案。沒有把 SQL 放進 `supabase/`、升級 manifest 或預設測試；沒有連接 Docker、B/C 層或 3000。**僅合併應用程式修改，仍不能保證真 PostgreSQL 的 8 秒限制內完成預覽。**

協調者提供的真 C 層證據：既有 5 個候選時，`app_import_read` 為 4.0／3.1 秒；貼上 11 個候選時，server action 約 8.3 秒後回報 `canceling statement due to statement timeout`。這些不是本工作者的量測。主要成本來自 payload 內對 trips 的 RLS，以及每列／每欄重複的 allowed → role／writable／lifecycle／member 查詢。

## 同一請求的呼叫次數

從 `actions.ts` → `ImportService` → `SupabaseImportRepository` 追查。前版次數由舊呼叫鏈逐項計數，新版以計數 transport 測試斷言。下表只算顯式 RPC；`requireMember`、`createRequestContext`、`authorizeTripAction(..., 'ai_add')` 不變。

| 路徑 | access 前→後 | history 前→後 | read 前→後 | 其他不變的 RPC |
| --- | ---: | ---: | ---: | --- |
| 預覽 action | 3→1 | 3→1 | 1→1 | prepare ×1 |
| 首次套用 | 2→1 | 2→1 | 1→1 | preview ×1、apply ×1 |
| 部分批次的新預覽續寫 | 2→1 | 2→1 | 2→1 | preview ×1、apply ×1 |
| 已成功 hash 重送 | 1→1 | 1→1 | 1→1 | preview ×1；不再 apply |
| 舊版本、沒有並行成功收據 | 2→1 | 3→2 | 1→1 | preview ×1；拒絕，不 apply |
| 單獨歷史 action | 1→1 | 1→1 | 0→0 | 無 |

`prepare` 內部仍呼叫 read 一次，因此一次完整預覽是 **2→2 次 read**。`apply` 內部也保留 read（已成功 hash 的 SQL replay 可提早返回），所以首次套用是 **2→2**，部分批次續寫是 **3→2**。不能把顯式 RPC 與 DB 內部呼叫混算，也不能宣稱此次 app 修改把所有預覽 read 減半。

預覽使用 `previewWithHistory`，Supabase 以同一份完整歷史檢查 request ID 內容衝突並回傳畫面。repository 的精確 `find` 仍保留；歷史有上限的 MOCK 會查原本的收據索引，因此舊 request ID 不會因移出畫面歷史就漏掉衝突。它沒有新增收據，prepare 也不改變歷史，所以不需在 prepare 後重讀歷史；若另一視窗剛套用，使用者仍可重新載入歷史。套用在入口重新授權，以新讀取的快照和收據重建 hash；私人 `buildPreview` 不接受瀏覽器提供的「新快照」。沒有跨請求、跨 actor、跨 trip 快取。

仍保留：actor／target 綁定、解析驗證、確認 hash、自身預覽 hash、舊版本、選取範圍與依賴、重送內容衝突、並行成功收據重查、RPC 內重新 guard／prepare 比對／CAS 和 transaction。`historyMock`、`undoMock` 的授權及讀取不變。

新增單元測試以真 Supabase adapter 及計數 transport，斷言各條路徑的完整 RPC 順序、跨請求新版本、部分批次續寫、撤權與 stale 拒絕。既有服務並行、confirmation、巢狀 scope 與安全撤銷測試保留。

## SQL 提案與權限決策

提案：[proposed/app_import_read_perf.sql](proposed/app_import_read_perf.sql)。檔案有獨立的 APPLY／ROLLBACK 區段；**不能把整份當 migration 執行**。只在此輪的記憶體 PGlite benchmark 載入過。

只用 `LATERAL` 包住 payload 還不夠：目前 `app_import_adapter` 是 `NOBYPASSRLS`，trips、候選及其他快照表的 RLS 仍會逐列執行 `app_import.allowed(trip_id)`。把 allowed 的結果寫入可由客戶端設定的 GUC 並讓 policy 信任它，會產生授權缺口，因此此提案不採用 GUC 快取。

此提案採用明確需要 owner 審核的執行脈絡變更：讓**既有** `app_import_read(uuid)` 使用**既有** `app_import.guard(uuid)` 的可信擁有者，並設定 `row_security=off`。不新增 RPC、角色、表、policy 或客戶端授權。前置檢查要求該擁有者已能繞過快照各表 RLS（既有 table owner 或 BYPASSRLS）；否則整個 transaction 中止。這不是讓 `app_import_adapter` 全域繞過 RLS，其餘 RPC 仍用原角色。

每次 read 先呼叫未修改的 locking guard，再計算原有 `app_import.allowed(p_trip)` 一次（NULL 也拒絕）。guard 內原有 role／writable／lifecycle／member 與鎖定不變；這些固定成本不再隨候選數或欄位數倍增。允許後，以原有 p_trip 篩選讀取，原有 actor／trip／undone／written_row 條件保護 records；來源內容只隨自己的 records 回傳。payload 每候選只算一次，使用 `CROSS JOIN LATERAL (... OFFSET 0)` 防止 planner 攤平後在欄位迴圈重算。原 payload helper（含幣別）、欄位名、排序、JSON null／missing／locked、records 與 version 算法均保留。

owner 必須審查這項執行脈絡變更。它用同樣的 trip guard 和 allowed 明確限制可讀集合，取代此函式內重複的 adapter RLS；若未來新增其他限制性 policy，必須同步審查，不能只靠此版提案。這不是宣稱任意未來 policy 或損壞的管理員 ledger 都等價。rollback 還原原函式本體、app_import_adapter 擁有者及 row_security 設定；沒有資料改寫。

## PGlite 實測

命令：

```bash
node --experimental-strip-types scripts/import/bench-read-perf.mjs
```

非預設腳本；拒絕 `DB_TEST_URL`，不接受連線參數，不讀 dotenv，不發網路請求。沿用 `stagingDatabase`、完整 upgrade manifest 與合成帳號／旅程。每個大小先跑一次暖身，再取三次的中位數（含測試 JWT role 設定與 JSON 傳回）；不是 PostgreSQL／PostgREST 或 Windows Edge 的延遲預測；未隔離整台機器的 CPU 負載，沒有提高任何 timeout。

| 既有候選 | 原版 ms 中位數（min–max） | 提案 ms 中位數（min–max） | 倍率 |
| ---: | ---: | ---: | ---: |
| 0 | 8.69（8.20–13.51） | 5.68（5.52–10.96） | 1.53× |
| 5 | 135.07（130.51–175.55） | 8.52（8.40–14.23） | 15.85× |
| 15 | 305.32（287.19–328.63） | 12.15（10.78–12.20） | 25.13× |
| 50 | 1150.46（952.65–1347.08） | 31.41（27.81–32.41） | 36.63× |
| 200 | 3371.02（3019.35–3431.36） | 77.35（70.03–87.36） | 43.58× |

每個大小以 `deepEqual` 比較 organizer／participant 的原版與提案完整 JSON（含 version）；rollback 後再比較完整 JSON。合成候選含繁中／韓文、空字串／NULL、零元、KRW／JPY／TWD／旅程幣別 fallback、false、map／branch ID、個人來源 records；另一旅程有 sentinel，不可漏入結果。每份 snapshot 只含當前 actor 的 records；兩人的個人來源標題刻意不同，避免相同樣本掩蓋來源外流。原始量測：[proposed/pglite-read-perf.json](proposed/pglite-read-perf.json)。

每個大小都在原版、提案及 rollback 驗證同樣十種拒絕（共 150 次）：非成員、沒有 JWT、anon 無 execute、participant 撤權後持原 JWT、匯入關閉、phase1 關閉、停權、legacy、封存與維護 policy。拒絕測試會推進 trip version，因此輸出相等的比較固定在相同資料狀態，沒有忽略 version 斷言。

## 本輪檢查與協調者接續

應用程式提交：`108f226`（請求內重用讀取）、`60a540c`（保留有上限歷史的精確收據查找）。以下命令都未變動 package／env／SQL 安裝檔。

| 命令 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0，0 型別錯誤 |
| `npx eslint 'app/trip/[id]/import/actions.ts' lib/import/service.ts lib/import/service.test.ts lib/import/supabase.ts lib/import/supabase.test.ts scripts/import/bench-read-perf.mjs` | exit 0，0 errors／0 warnings |
| `npx eslint tests/db/import-adapter.test.mjs` | exit 0，0 errors／0 warnings |
| `npm test` | 791 passed／0 failed／0 skipped |
| `npm run test:scripts` | 169 passed／0 failed／0 skipped |
| `npm run test:db` | PGlite 251 passed／0 failed／0 skipped；包含新增 bundled preview 案例 |
| `node --experimental-strip-types --test lib/import/service.test.ts lib/import/supabase.test.ts` | 34 passed／0 failed／0 skipped |
| `node --experimental-strip-types scripts/import/bench-read-perf.mjs` | exit 0；5 組效能量測、15 個完整輸出比較、150 次拒絕 |

歷史上限案例先在 `/tmp` 複本換回 `108f226` 的 service，單獨執行新增測試：預期失敗 1/1（Missing expected rejection）；還原最終程式後 34/34 通過。沒有刪測試或放寬斷言。初版量測 fixture 的切換測試會推進 version，曾造成 equality 失敗；改為在相同狀態比較，仍完整斷言 version。

最終應用程式內容為 `60a540c`；SQL 提案與原始量測提交為 `72bca04`。最後的交付提交只補此驗證文件，不變動受測程式。

最終 mock 在共用 `flock /tmp/trip-e2e.lock` 內依序執行，每次只一個 project；先設定使用者指定的 `LD_LIBRARY_PATH` 與 `FONTCONFIG_FILE`。外層實際命令為 `flock /tmp/trip-e2e.lock python3 /tmp/phase4a-perf-run-final.py`，其中每個子命令及結果如下（`TRIP_E2E_PROJECTS` 由 runner 設為該次 project）：

| 子命令 | 結果 |
| --- | --- |
| `npx playwright test --config=playwright.ai.config.ts --project=desktop-chromium` | 10 passed／0 failed／0 skipped |
| `npx playwright test --config=playwright.ai.config.ts --project=mobile-pixel` | 10 passed／0 failed／0 skipped |
| `npx playwright test --config=playwright.ai.config.ts --project=mobile-iphone` | 10 passed／0 failed／0 skipped |
| `npx playwright test --project=phase1-management tests/e2e/pretrip.spec.ts` | 2 passed／0 failed／0 skipped（390／1365 寬候選池） |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | exit 0，17/17 靜態頁；與 dev/e2e 分開執行 |

共 32 passed／0 failed／0 skipped／0 flaky。三個匯入 project 分別為 1440／390／390 寬，包含 360／430、三主題、錯誤保留輸入、選三筆、重送、舊版本、換帳號、原 JSON、歷史與撤銷。截圖與逐項 JSON／log 均在本 worktree 的 `test-results/finish/perf/`（git-ignored）；原始 PGlite 數字另有前述已提交 JSON。

啟動失敗紀錄：早先 mobile-pixel 有一次 webServer 啟動失敗（0 案例執行），因已結束的桌面沙箱留下 PID 鎖，另一 PID namespace 的同號程序被誤判為存活。先以主機唯讀程序查核確認此 worktree 的隔離目錄沒有伺服器，才在共用鎖內移除本 worktree 的閒置鎖，改在可看見真 PID 的環境依序重跑全部最終 mock 與建置。沒有停止其他 worker、改 timeout、force click 或忽略失敗。

本輪未執行真 PostgreSQL／PostgREST／Windows Edge 或 Docker；沒有套用 SQL 提案到 B/C 層。PGlite 的 251 個 DB 回歸測試載入原 upgrade manifest，並非把提案當成既有 migration；提案的相等／拒絕／rollback 證據來自非預設 benchmark。此界線不能以 mock 通過替代。

協調者使用此 worker 分支的應用程式碼，在指定合成測試服務執行：

```bash
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
# 分開執行，一次一個 suite；不使用日常試用帳號或旅程。
flock /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=ai-candidates LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
flock /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=import LOCAL_APP_URL="$COORDINATOR_C_APP_URL" npx playwright test --config=playwright.local.config.ts
node --experimental-strip-types scripts/local/verify-import.mjs --layer c
node --experimental-strip-types scripts/local/verify-api.mjs --layer c
node --experimental-strip-types scripts/local/verify-concurrency.mjs --layer c
```

這些既有小 fixture 套件不能證明大旅程效能。協調者還需在**獨立測試 trip** 以 5／15／50／200 個既有候選，貼上 11 個不同合成候選，分別量測 read／prepare／apply 和完整 server action；維持 authenticated `statement_timeout=8s`，確認預覽不改候選／投票／正式行程，選三個只新增三個，重試不重複。只跑 app 修改時若仍 timeout，應記為尚未解決的 SQL 缺口。只有 owner 明確決定後，才另外在隔離可丟棄資料庫評估此 SQL 的 APPLY、完整 DB/RLS/並行套件與 ROLLBACK；本輪不要求或授權協調者將提案套用日常試用庫。
