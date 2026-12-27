# 協調者執行手冊：僅可丟棄 p 層

**57014 harness 修正與同 seed 重跑見 [TIMEOUT_HARNESS.md](TIMEOUT_HARNESS.md)。以下原版遇逾時即停止及需八份原版 JSON 的敘述已由該文件取代。**

本 worker 沒有執行以下 Docker／真 DB／3200 指令。所有預期輸出是驗收條件，**不是已通過的結果**。SQL 審查見 [SQL_REVIEW.md](SQL_REVIEW.md)。所有命令從本 worktree 根目錄執行；不在 live checkout 執行，不使用 3000、B/C 的 URL、帳號或資料。不設定 DB_TEST_URL 指向 p，也不對 p 跑 DB bootstrap（會刪 schema）；DB regression runner 自己建立一次性 PG 容器。

## 空間與啟動

已量 `/mnt/d` available=64,785,399,808 bytes，約 60.34 GiB；WSL workspace available=764,550,832,128 bytes。PowerShell 不在 PATH，因此 Windows Get-PSDrive D 的直接結果未知。沒有執行 Docker disk usage。60 GiB=64,424,509,440 bytes，只餘約 0.34 GiB 門檻餘裕；建置／其他程序可能使稍後 preflight 拒絕。請先由協調者重新量，不清理 B/C 或自行降低門檻。

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
git status --short
git rev-parse HEAD
df -B1 --output=avail,target /mnt/d .
docker system df
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-layer.mjs --layer p up
```

預期 preflight 全部 PASS，CLI=3.8.0、PG17、D 槽至少 60 GiB、3200 與 55620–55629 可用；up 最後 `PASS LOCAL_PERF_READY seed=separate`。p 用 C 的 upgrade manifest、Auth/PostgREST/Storage/Realtime 與 loopback network，沒有一般 local-seed，也不會產生或讀取共用 credentials.local.txt，更不建立 alpha／日常 roster。若 p 的既有 ready plan 漂移，拒絕自動升級；只可拆掉 p 重建。

映像預估：CLI 版本與 C 相同、相同 PG17 與 excluded services，預期共用既有映像，新增 image bytes=0；worker 未查 Docker，**無法確認快取完整**。若 CLI 顯示要 pull 缺少的版本，先停下並重新估算空間。新 p volumes 粗估 0.5–2 GiB、WAL／反覆種子與 profiling 尖峰 1–3 GiB，App／報告／截圖額外 0.5–2 GiB；是規劃上限而非實測。既有 60 GiB 預檢照舊保留 50+10，不因共享映像降低。

## 固定種子與原版

```bash
node --experimental-strip-types scripts/import/bench-real.mjs --layer p seed
node scripts/local/perf-sql.mjs --layer p status
node scripts/local/perf-sql.mjs --layer p snapshot
node scripts/local/perf-sql.mjs --layer p profile-on
node --experimental-strip-types scripts/import/bench-real.mjs --layer p original
```

profile-on 若 p 容器的既有 socket 管理員不可用而拒絕，整輪統一維持原設定，略過四個 profile-* 命令並明列內部 read 耗時未驗證；不可跑到一半改 profiling 設定後合併比較。

預期 seed `sizes=5,15,50,200 existing_overlap=0% synthetic_only=true`。每尺寸固定一份只讀旅程，同一份種子貫穿四版本；每次確認另外建等價旅程，選三筆，清除的只限 fixture 的 UUID。每個只讀 run 結束後，只清除該 fixture trip／actor 的 prepare rows（不在 timer 內），避免四版本累積碰到既有 32 預覽上限；候選／投票／方案／行程與版本不動。

每尺寸 run=0 首輪、run=1..5 暖機，共 24 次預覽與 24 次確認嘗試。原始 CSV／summary 在 `test-results/p4a1/original.*`。原版 read 的 organizer/member 共 8 個 outcome 存 `read-original.json`；成功項有 JSON，timeout 項沒有 result；後三版本依 TIMEOUT_HARNESS.md 規則比對。seed file 只含合成 UUID／email／基準資料，沒有密碼或 token；再次登入前只重設已核對 synthetic=true 的精確帳號，再走 GoTrue password login。

RPC timer 含 PostgREST 往返；read／prepare／apply 各列，成功才有 real_pg_ms，57014 與失敗步驟保留 code/message，失敗耗時空值。`preview_service_and_prepare` 是完整共用 ImportService+prepare，**不是 Next action**；Next action 另在瀏覽器量。CSV 的 pglite_ms 一律空，不能挪用舊提案數字。

若原版逾時：保留逐尺寸／逐角色 read CSV、JSON、失敗步驟與 exit 1，繼續其餘尺寸與六輪 bench；不把逾時當成八秒成功。原版 baseline 保留成功 JSON／timeout；原版逾時項改驗 optimized 與 reapplied 的 JSON 相等，明列無原版 JSON 可比。詳見 TIMEOUT_HARNESS.md；不得調高 authenticated timeout。

## 瀏覽器與完整 action

另外一個終端啟動 p App（全程只有此 worktree 的 App，不與 build/e2e webServer 並跑）：

```bash
node scripts/local/perf-layer.mjs --layer p app
```

預期列出 `http://127.0.0.1:3200`，只能指向 55621。以下在測試終端逐個執行，一次一個瀏覽器 run；`--list` 可先確認只有五個案例。

```bash
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
flock /tmp/trip-e2e.lock env LOCAL_LAYER=p LOCAL_SUITE=p-perf LOCAL_APP_URL=http://127.0.0.1:3200 PERF_LABEL=original LOCAL_PERF_DEVICE=desktop-chromium npx playwright test --config=playwright.local.config.ts
```

預期 **5 passed／0 failed／0 skipped**；四尺寸各首輪+5暖機，另內建十筆範例六次。每次預覽核對 11 筆且可勾選、資料不變；確認測試用另一份等價旅程，核對只增三筆，刷新查收據不重送。`preview/confirm_click_to_visible` 與 `preview/confirm_server_action_http` 分列；後者由唯一 Next-Action POST 的 request.timing().responseEnd 量完整 HTTP action，含網路及 streaming，並非純 server CPU。無法辨識的失敗記 failure，不冒認 SQL timeout。此 suite 不啟動 mock 或 webServer，也不抓外部來源網址。

手機用相同命令單獨替換 `LOCAL_PERF_DEVICE=mobile-pixel`。每版本／裝置 CSV、summary、收據 PNG 分開命名，均在 `test-results/p4a1/`；原版與新 UI 的預選規則都能用明確 check/uncheck 選三筆，不需 force click。此 suite 不取代 UI worker 的預設零選取／主題／關閉與 focus 回歸。

## 每次內部 read 的獨立 profiling

此段是獨立 pass，不能把統計輪詢等待加進體感或 service/action 耗時。先在 p 由已核對的管理員啟用函式統計；不改 authenticated 的 8s、grants 或 function settings。

```bash
# profile-on 已在原版常規 bench 之前設定；此處不再切換設定。
node --experimental-strip-types scripts/import/bench-real.mjs --layer p profile-original
```

profile-on 不授予 postgres login 或 authenticated 新權限；它透過已核對的精確 p 容器、Unix socket，使用既有 supabase_admin，先驗 current_user／rolsuper 再 ALTER SYSTEM。若此 socket 管理員不可用，保留錯誤並將內部 read 分拆標記未驗證，不授權 authenticated、更不碰 B/C。`LOCAL_DEBUG=1` 只為 SQL 管理工具印 ERROR/CONTEXT，可協助協調者查拒絕原因；不要輸出 CLI status 金鑰。成功後必須全程保持同一 profiling 設定，包含原版／修正／回復／重套。

完整成功時預期 `LOCAL_PERF_PROFILE reads=144`；含失敗時依 CSV 計數，不當成 144 次成功。開始先等 25 秒，讓前一輪 pending stats flush。每個成功的 read／prepare／apply RPC 前後讀 pg_stat_user_functions；每 100ms 輪詢，最多等 25 秒（另加查詢本身耗時）。PostgreSQL 15+ 的 pooled backend 閒置統計可能約 10 秒才 flush，原本 4 秒不足。只有 calls delta 等於該 RPC 的已知讀取次數才記 total_time delta；0 到期、超過預期或負值都失敗，duration 空值，`observed_read_count` 保留實際 delta（包含 0／>1），不假裝成功。

已核對 SQL：Phase 3 `20261226000500_import_adapter.sql` 的 prepare 在驗證 snapshot 時呼叫一次 app_import_read；Phase 4 `20261226000800_review_fixes.sql` 的 apply 在版本檢查時呼叫一次，不隨 operations 筆數增加。apply 若已套用同 hash，會在 read 之前回傳（0 次），此 profile 每輪使用新 request／獨立寫入 fixture，不走該重送分支。三個已知 profile 路徑（直接 read、prepare、首次 apply）預期均為 1；因此目前 >1 一律失敗，未發現可接受的固定多次內部 read 路徑。

輪詢不計入 RPC timer 或函式 total_time delta；`profile_preview`／`profile_confirm` 只記驗收 outcome、耗時留空，summary 不把空耗時算成 0。profile 時關閉測試瀏覽器，不手動操作 p App。先執行獨立常規 bench，再 profiling，避免首輪／暖機定義混淆。每版本 144 次成功取樣若各約等 10 秒，僅等待就約 24 分鐘；若都用滿 25 秒約 60 分鐘，另加開頭 25 秒、SQL 查詢、RPC、fixture 建立與清理時間；實際 flush 時間需真庫確認。後面每個版本照相同次序。

## 套用、回復、再套用

在沒有待確認請求／瀏覽器執行中的情況，依序執行；每個命令成功才往下。瀏覽器指令同前，逐版換 PERF_LABEL；手機另外一次 run。

```bash
node scripts/local/perf-sql.mjs --layer p apply
node --experimental-strip-types scripts/import/bench-real.mjs --layer p optimized
# 執行上面的五案瀏覽器命令，PERF_LABEL=optimized
node --experimental-strip-types scripts/import/bench-real.mjs --layer p profile-optimized

node scripts/local/perf-sql.mjs --layer p rollback
node --experimental-strip-types scripts/import/bench-real.mjs --layer p restored
node --experimental-strip-types scripts/import/bench-real.mjs --layer p verify
# 瀏覽器 PERF_LABEL=restored
node --experimental-strip-types scripts/import/bench-real.mjs --layer p profile-restored

node scripts/local/perf-sql.mjs --layer p apply
node --experimental-strip-types scripts/import/bench-real.mjs --layer p reapplied
# 瀏覽器 PERF_LABEL=reapplied
node --experimental-strip-types scripts/import/bench-real.mjs --layer p profile-reapplied
```

預期 apply `privileges=unchanged`；rollback 另有 `exact_original=true`；每版本輸出 `LOCAL_PERF_READS <label> reads=8` 及 success／timeout／comparison_failure；逐列 comparison 才是比對依據。同種子 dataSnapshot（包含 trip.version、候選、memos、plans、itinerary、votes）必須與原 baseline 完全一致。每版本常規 bench 的成功／timeout／failure 以 CSV 為準，不將不同 step 或首輪／暖機混算。溫預覽目標：5/15 候選 median ≤2s、50/200 ≤5s，各組零 timeout；用瀏覽器 click_to_visible 判定，不用 PGlite 或 profile ms。

無需瀏覽器的自動順序也有：`node --experimental-strip-types scripts/import/bench-real.mjs --layer p sequence`，會執行 original→apply→rollback→apply，任何 mismatch／一般 failure 或修正版 timeout 即停；原版／回復版 timeout 繼續並保留最終 exit 1。只能在剛 seed、尚未存 read-original.json 時用，不能與上述手動 sequence 重跑混在同一證據目錄。不要刪失敗證據來覆寫結果；新輪用新 p stack／另存舊 artifacts。

## 正確性與回歸（修正版 p）

```bash
node --experimental-strip-types scripts/import/correct-real.mjs --layer p run
node --experimental-strip-types scripts/local/verify-import.mjs --layer p
node scripts/local/verify-api.mjs --layer p
node scripts/local/verify-concurrency.mjs --layer p
flock /tmp/trip-e2e.lock env LOCAL_LAYER=p LOCAL_SUITE=import LOCAL_APP_URL=http://127.0.0.1:3200 LOCAL_SHOTS=test-results/p4a1 npx playwright test --config=playwright.local.config.ts
flock /tmp/trip-e2e.lock env LOCAL_LAYER=p LOCAL_SUITE=ai-candidates LOCAL_APP_URL=http://127.0.0.1:3200 LOCAL_SHOTS=test-results/p4a1 npx playwright test --config=playwright.local.config.ts
```

`LOCAL_SUITE` 精確名稱：**p-perf、import、ai-candidates**。其他 C persistence／trial suites 不允許 p。既有 ai-candidates 的 UI 斷言必須用 UI worker 整合後的對應版本；本 SQL worktree 不更改其預選行為或降低斷言。

correct-real 預期五個 PASS：IDENTITIES、PRIVATE_RECORDS_ACCOUNT_SWITCH、PREVIEW_ONLY_THREE_REPLAY_RACE、VERSION_STATE_REVOKED_AFTER_PREVIEW、UNDO_PRESERVES_VOTES_EDITS_PRIVATE_SCHEDULED。包含 organizer/member、group spectator、uninvited、revoked、anon、跨旅程、切換 caller，預覽不改資料、只增三筆、並行重送、fresh service history、版本／狀態／撤權後拒絕。另五筆獨立撤銷 fixture 分別驗 voted／edited_later／private_notes_by_others／placed／未動項，保留所有原因及原資料。RPC race 為同時兩次真 JWT 請求；兩瀏覽器視窗競爭另由既有 ai-candidates 第 2 案驗。結果檔 `correctness.json` 若只有部分 PASS，不能宣稱整套通過。

既有 verify-import 預期 2 PASS；verify-api 預期 16 PASS；verify-concurrency 預期 8 PASS；import suite 1 passed、ai-candidates 3 passed（以實際版本為準，不能移用前輪數字）。這些工具用 test-only fixture 帳號，不用 alpha。

另跑完整真 PostgreSQL DB regression：先停止 3200 App（Ctrl-C，正常退出隔離 workspace lock），再執行以下獨立容器 runner。它共用 C 的 PG17 image，沒有 image 才直接拒絕，端口已避開 p；每個 suite 自建空 DB，**不是連 p 或 C**。

```bash
node scripts/local/test-db-real.mjs
```

這會在原 manifest 跑完整 suites，新增 `import-read-perf.test.mjs` 會另實際執行 reviewed apply／rollback／reapply、原 RLS／soft-delete 與 metadata 回復。整個既有 suite 不是全部套修正版，報告需明列此界線。PGlite `npm run test:db` 的數字另欄，不填到 real_pg_ms。

## 保存與拆除

先把 artifacts 保存到協調者交接目錄；不要複製 .local-supabase 全目錄、env、credentials 或登入 session。至少保留 raw CSV／summary／read equality／函式 snapshots／correctness／截圖、受測 SHA、命令 exit codes 與 Docker disk/disk free 前後值。

```bash
mkdir -p test-results/p4a1/function-snapshots
cp .local-supabase/p/perf-snapshots/*.json test-results/p4a1/function-snapshots/
node scripts/local/perf-sql.mjs --layer p profile-off
# 先在 App 終端 Ctrl-C；不對 3000 或別的 worktree 停程序。
node scripts/local/perf-layer.mjs --layer p teardown
df -B1 --output=avail,target /mnt/d .
docker system df
```

預期 `PASS LOCAL_PERF_TEARDOWN_P_ONLY`。拆除只接受精確 `supabase_*_trip-record-local-p` 容器／volume、p network 與此 worktree `.local-supabase/p`；不 global prune、不刪 tool-home／共用 credentials、不停 B/C。部分啟動或已停止的 p 也能依精確 generated config 拆除，不要求 DB 仍 healthy。若 profile-on 未成功，省略 profile-off並註明；teardown 移除整個 p volume 後其設定也不會留下。
