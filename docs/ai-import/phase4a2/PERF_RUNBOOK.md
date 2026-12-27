# Phase 4A.2｜p 層正式建置與量測

本文件交給 coordinator 執行。本輪程式工作者沒有執行 Docker、Supabase CLI、建置、Playwright 或真庫命令；沒有讀取環境檔或 credentials。所有命令只在 `my-trip-app-wt-4ab`，只用合成資料。不得改指日常 C、B、3000 或其他 checkout。authenticated 的單次 SQL 逾時維持 8 秒。

## 目前必須先停下的條件

現有 `lib/import/supabase.ts` 的 `localImportEnabled()` 呼叫 `localAuthEnabled()`；後者在 `NODE_ENV=production` 永遠回 false。因此 production 的 `app/trip/[id]/import/actions.ts` 會使用 `MockWorkspacePool`，不會走 p 的 `app_import_read/prepare/apply`。真 Auth session 無法改變這項判斷。現有瀏覽器 client 使用 `supabase-js` localStorage，專案沒有 `@supabase/ssr`。

本任務不授權改 App 功能或關閉環境檢查，故工具保留此邊界。driver 在碰 Docker／Auth／DB 前拒絕 production 量測，回 `LOCAL_PERF_PRODUCTION_IMPORT_USES_MOCK`、exit 1，保存 `blocked.json` 與兩裝置各六列 `not_reached` CSV。這不是預覽成功，也不是 apply 寫入失敗。**不得為了量測把 production 改成 development、設 local auth 或把 mock 收據當成真庫證據。** 需要 owner 另行決定是否授權正式模式的真庫匯入路徑；本工具沒有加該入口。

先做無服務的能力檢查：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
git status --short
git rev-parse HEAD
node scripts/import/p4a2-run.mjs --plan
node scripts/import/p4a2-run.mjs --check-production
```

目前最後一行預期 exit 1；此時不用建立 p 或花磁碟建置來證明同一項阻塞。以下是 coordinator 在此阻塞經另行授權處理、能力檢查通過後的完整執行順序。也可單獨驗建置與隔離；不能因此宣稱瀏覽器真庫量測完成。

## 1. 唯讀檢查與建立 p

重新量 Windows D 槽實際 free bytes、WSL 容量、映像快取與工作樹大小，保留時間。60 GiB = 64,424,509,440 bytes；不降低門檻。啟動前 free 僅高於門檻約 187 MiB 時，不足以推定新 volume＋建置尖峰安全。預留量須包含新 p volume、WAL、隔離來源副本、`.next` 與量測輸出；不拿前輪結束淨差額代替尖峰。不要 pull、prune、刪舊映像、刪舊 volume、停止 WSL 或動日常庫來通過檢查。

```bash
powershell.exe -NoProfile -Command '(Get-PSDrive D).Free'
df -B1 --output=avail,target /mnt/d . /tmp
du -sh . node_modules /tmp/trip-record-p-prod-* 2>/dev/null
docker system df
node scripts/local/local-preflight.mjs --layer p --port 3200
```

唯讀 preflight 與尖峰空間評估都通過才繼續，保留每行 exit code，失敗不以管線或 `|| true` 隱藏：

```bash
node scripts/local/perf-layer.mjs --layer p up
node --experimental-strip-types scripts/import/bench-real.mjs --layer p seed
```

p 固定 project `trip-record-local-p`、API `127.0.0.1:55621`、DB `127.0.0.1:55622`、App `127.0.0.1:3200`。工具核對精確容器、loopback 綁定、PG17 與 authenticated 8 秒。不要列印 CLI status、keys、session 或複製 `.local-supabase` 全目錄。

## 2. Reviewed SQL 與前後 snapshot

唯一允許的 SQL 是 `supabase/phase4a1/perf-only.json` 的 reviewed 版本：

| 檔案 | SHA-256 |
| --- | --- |
| `20261227000100_import_read_perf.sql` | `a7555fb7ab31d2c7cd57523f3ff08321a6be2398959edbc65fbcbaf3e283f435` |
| `20261227000100_import_read_perf.rollback.sql` | `d9c3930f0a88f31dc0a54f1e0a7b7a3fc27e826183bfd56fbfac321bf08c36ff` |

已與上一輪 handoff 的 SQL 副本逐位元核對相同；不採用 `277047e`，不設定 `row_security=off`。

以下先設定一個新的證據目錄；將 `<日期時間>` 換成這輪識別，不可沿用已有輪次的目錄：

```bash
P4A2_STAMP=$(date +%Y%m%d-%H%M%S)
export P4A2_OUT=/home/frank/trip-record-handoffs/ai-preview-release/run-$P4A2_STAMP/perf
mkdir -p "$P4A2_OUT/function-snapshots"
node scripts/local/perf-sql.mjs --layer p status
node scripts/local/perf-sql.mjs --layer p snapshot
cp .local-supabase/p/perf-snapshots/snapshot.json "$P4A2_OUT/function-snapshots/before.json"
node scripts/local/perf-sql.mjs --layer p apply
node scripts/local/perf-sql.mjs --layer p snapshot
cp .local-supabase/p/perf-snapshots/snapshot.json "$P4A2_OUT/function-snapshots/after.json"
node scripts/local/perf-sql.mjs --layer p status
node scripts/local/perf-sql.mjs --layer p profile-on
```

預期 apply `privileges=unchanged`、status `state=applied`。snapshot 包含 function definition、owner、ACL、proconfig、SECURITY；工具在交易內比較 metadata。不能只看執行較快就稱新版生效。profile-on 使用精確 p 容器的既有 `supabase_admin` socket，不授權 authenticated，也不調高 timeout；不可用時保留失敗，內部 read 統計須標未驗。資源採樣的 DB 等待／鎖也只使用此 p admin 路徑，且為唯讀彙總，不記 query text、JWT 或私人欄位。

## 3. 建立、啟動及核對正式產物

```bash
node scripts/local/perf-layer.mjs --layer p build-prod
node scripts/local/perf-layer.mjs --layer p verify-prod
```

`build-prod` 真正執行 `next build --webpack`。來源只複製既有隔離 allowlist，排除 dotenv；沿用 isolatedEnv／offline network harness。預設 Next `.next` 位於 `/tmp/trip-record-p-prod-<工作樹絕對路徑雜湊>/`，不改 `next.config.ts` 或預設 distDir。不同工作樹有不同產物，不碰 owner checkout；同一產物正在服務時拒絕重建。不要在此執行 `npm run build`。

`production.json` 是小型 JSON，記 BUILD_ID、bundle SHA-256、來源 fingerprint、public env fingerprint、git SHA、dirty、指令、NODE_ENV、mode、API、App URL 與開始時間；不保存金鑰。`start.json` 另記實際 start 指令及時間。`verify-prod` 重掃 client static 與 server 產物，兩邊都須包含 p URL；拒絕 URL 中的 B/C `55420–55429`／`55520–55529`、3000、其他 loopback API 或 remote Supabase；原始數字常數不當 URL 誤判。啟動時再核對目前 p 的 public env fingerprint，拒絕不同 p keys 的舊產物。

在另一終端維持以下前景程序：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
node scripts/local/perf-layer.mjs --layer p app-prod
```

這執行既有產物的 `next start --hostname 127.0.0.1 --port 3200`，不是 dev。production 保持 `NEXT_PUBLIC_LOCAL_AUTH` 空值，沒有 test login，R2 local override 關閉。App 與 API 的 server fetch 只允許 p／3200。等此終端顯示 Ready 才開始 rounds。正常 Ctrl-C 僅停止此終端的 App；不要對其他程序送訊號。若 SIGKILL 留下 `serving` marker，先由 coordinator 核對這個產物的程序確實消失，保留紀錄，再只移除此 marker；不可盲目刪鎖。

從測試終端保存小型記錄（不要複製整個產物）：

```bash
P4A2_ARTIFACT=$(node --input-type=module -e 'import {productionDirectory} from "./scripts/local/perf-production.mjs"; console.log(productionDirectory())')
cp "$P4A2_ARTIFACT/production.json" "$P4A2_OUT/production.json"
cp "$P4A2_ARTIFACT/start.json" "$P4A2_OUT/start.json"
node scripts/local/perf-layer.mjs --layer p verify-prod
```

## 4. 固定輪次，一次一輪

driver 自取 `/tmp/trip-e2e.lock` 的 nonblocking flock；build-prod、既有 bench／profile CLI 也取同一鎖。不要在 driver 外再包相同 flock（會自鎖），不要同跑其他 build/profile/E2E。人工或其他工具的重型命令也必須遵守這把鎖；它不能偵測所有不合作程序。

```bash
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
node scripts/import/p4a2-run.mjs --round 5-r1 --out "$P4A2_OUT"
node scripts/import/p4a2-run.mjs --round 15-r1 --out "$P4A2_OUT"
node scripts/import/p4a2-run.mjs --round 50-r1 --out "$P4A2_OUT"
node scripts/import/p4a2-run.mjs --round 200-r1 --out "$P4A2_OUT"
node scripts/import/p4a2-run.mjs --round 200-r2 --out "$P4A2_OUT"
node scripts/import/p4a2-run.mjs --round 200-r3 --out "$P4A2_OUT"
```

依序手動執行、保留每次 exit code。失敗先保存證據，不重用相同 out/round（mkdir 拒絕覆寫）。不要只保留最後成功輪；不自動重試。每輪內即使一裝置測試失敗，仍執行另一裝置與 direct pass；安全前置條件或致命 setup 失敗則保留部分結果並中止該路徑。若要診斷重跑，使用新的 evidence root 並註明原因，不能拿它替換固定主輪。

| round | 尺寸 | 瀏覽器順序 | 每裝置嘗試 |
| --- | --- | --- | --- |
| 5-r1 | 5 | desktop → mobile | 首次 1 ＋暖機 5 |
| 15-r1 | 15 | desktop → mobile | 首次 1 ＋暖機 5 |
| 50-r1 | 50 | desktop → mobile | 首次 1 ＋暖機 5 |
| 200-r1 | 200 | desktop → mobile | 首次 1 ＋暖機 5 |
| 200-r2 | 200 | mobile → desktop | 首次 1 ＋暖機 5 |
| 200-r3 | 200 | desktop → mobile | 首次 1 ＋暖機 5 |

每輪最後才執行同尺寸六次 direct RPC/service pass，不與 browser 並行。共 72 次 browser attempts、36 次 direct attempts；各 attempt 包含獨立預覽與等價寫入旅程的再預覽／確認。首次指各輪第一個樣本，不宣稱冷 cache、冷 DB 或重啟 App。preview 種子在該裝置六次間固定，確認每次另建同尺寸旅程，沿用原始 A08 `reply1.txt` 11 筆，選且只選 candidate-1／2／3。

production browser 以 synthetic fixture 的 freshSession 走真 p password grant，再安裝標準 SSR `base64-` UTF-8／3180 字元 chunk cookies。因目前 App 實際使用 supabase-js，也寫入其預設 localStorage key；兩者只留在瀏覽器記憶體，不保存 storageState、trace、截圖、token 或 request body。這不驗 OAuth，也不新增正式產物的登入入口。

### 證據解讀

- `<round>/<device>/browser-<device>.csv`：每個 planned attempt 一列；時間戳、setup 結果、preview／confirm_preview／confirm／resend 結果與錯誤、RAF click→visible、各 matching server-action HTTP、browser RPC 次數及回應 bytes、實際新增／重送差異。初始六列先保存，致命失敗後未執行者仍為 not_reached。`.attempts.json` 是相同安全欄位，用於彙總。
- `<round>/direct/attempts.csv`：各 stage service 時間，direct read、兩個 prepare、首次 apply 的個別 RPC 時間與 outcome；`rpc.csv` 留每個 RPC 原始逐次資訊與 response bytes。這些不是純 DB CPU 時間。
- `<round>/summary.csv` 與各裝置／direct 的 `.summary.csv`：逐 round、device、stage、first/warm 列 median、max、success／timeout／other／not_reached。成功的有限耗時才入 median/max；未到達不是零毫秒，不列 write success 或 write failure。HTTP 包在畫面時間，prepare/apply 可能內含 read，不能把巢狀 spans 相加。
- 收據與完整資料檢查通過後才記成功。preview 要求候選、votes、memos、plans、itinerary、trip baseline 不變；確認驗真 DB 恰新增三列、原候選不變、其他集合不變；browser 重送同一個 apply action、direct 重送同 request/hash，檢查 DB 完全不變，再讀收據。HTTP 200 自身不足以判成功。
- `browser_rpc_count` 只計瀏覽器可見的 `/rest/v1/rpc/`，`browser_rpc_response_bytes`／`browser_response_bytes` 來自 Playwright request.sizes。server action 內的 RPC 不可由 browser network 推算，故 `server_rpc_count` 留空、scope=`not_observable_from_browser`；不能把 0 個 browser RPC 稱為 server 沒呼叫。另看 direct RPC 記錄與獨立 function-statistics pass。
- `<round>/resources.jsonl`：約每秒採樣，不重疊；docker stats 只傳精確 p 容器名稱、loadavg、MemAvailable／Swap、diskstats bytes／I/O ms delta、p admin 等待／鎖彙總。每次外部採樣限 2.5 秒，慢採樣可能大於 1 秒；保留 at/elapsed_ms。單檔最多 4 MiB，達上限寫 capped；不可用寫 unavailable，不捏造零。`/proc` 與磁碟計數是整個 WSL host 的背景訊號，不專屬 p；容器 CPU／記憶體才有 p 範圍。
- `execution.json` 保存 exit code、signal、spawn error code、固定 harness marker，以及 stdout／stderr 各最後 8 KiB 的清除敏感值後文字、bytes、truncated。逐行清除 JWT、含帳密 URL、token／password 等欄位，再截尾；單行超過 16 KiB 整行省略並標 truncated。等子程序 close 且 pipe 讀完才保存。完整輸出不落盤；截斷部分仍為未知。載入修正與重跑步驟見 [LOADER_FIX.md](LOADER_FIX.md)。

5／15 的暖機 preview median 目標各 <2 秒，50／200 各 <5 秒。確認到收據獨立報告，不套用五秒目標；首輪失敗也要列可靠性；最大值偶爾超過五秒不單獨判失敗。不得把 timeout 轉成八秒成功，或刪除失敗輪才宣布達標。

## 5. 代表性呼叫實際命中新函式

driver 每輪先保存 function snapshot 並以 reviewed rollback 的前置 fingerprint 核對當前 `prosrc`，拒絕原版／未知 SQL。這證明安裝狀態，不等同呼叫證據。browser 的真寫入 diff 可以拒絕 mock 成功，但不能識別每個 server RPC 的內部 read 次數。

在 browser 全部結束後，循序執行既有獨立 profiling pass（不需原版 equality baseline）：

```bash
node --experimental-strip-types scripts/import/bench-real.mjs --layer p profile-optimized
mkdir -p "$P4A2_OUT/profile"
cp test-results/p4a1/profile-optimized.csv "$P4A2_OUT/profile/"
cp test-results/p4a1/profile-optimized.summary.json "$P4A2_OUT/profile/"
node scripts/local/perf-sql.mjs --layer p snapshot
cp .local-supabase/p/perf-snapshots/snapshot.json "$P4A2_OUT/function-snapshots/after-profile.json"
```

這個 pass 自取相同 heavy lock；先等 25 秒 flush pooled stats，再以真 GoTrue JWT 呼叫 read／prepare／首次 apply。每個 `read_inside_app_import_read/prepare/apply` 成功列的 `observed_read_count` 必須等於 1，否則記 failure，不能把缺統計當成功；各 size 的新函式 definition／metadata 應與 after snapshot 一致。統計等待不加入瀏覽器、service 或 HTTP 耗時；不與主輪加總。此工具原有固定 4 尺寸×6 次，可能花數十分鐘；若 socket 管理員／統計不可用，保留錯誤並標內部 read 未驗證，不改 grants 或 DB timeout。`profile-optimized.*` 若已存在先由 coordinator 另存舊證據，避免覆寫。

## 6. 保存與拆除

保存合成 CSV、JSON、snapshots、build/start metadata、各命令 exit code 與 free-space 前後時間。App 先在其終端 Ctrl-C；不停止其他 worktree 或 3000。

```bash
node scripts/local/perf-sql.mjs --layer p profile-off
node scripts/local/perf-layer.mjs --layer p teardown
df -B1 --output=avail,target /mnt/d . /tmp
docker system df
```

若 profile-on 未成功，不執行 profile-off並註明。teardown 僅移除精確 p containers／volumes／network 與本 worktree p 目錄；不改 C。隔離 production artifact 暫留給 coordinator 核對，沒有自動刪其他工作樹 cache；空間不足時只可清理由本輪建立、且已確認停止服務的上述精確 artifact 目錄。此次不授權日常 C 升級。

## 既有證據與驗證邊界

上一輪 OFFLINE 的 `offline-scripts.log` 結尾確為 205 pass／0 fail，SHA 記在 OFFLINE.md 為 `14e8772`；169 是舊摘要，不能替換 log。上輪 excluded 手機第二輪 200 的首輪三階段成功，暖機 preview 五次成功；confirm_preview 為一次 57014＋四次等待「匯入預覽」heading 的 ASSERTION，沒有 confirm 列。CSV 沒有 RPC name、原始 server error、完整 request count 或寫入後 snapshot，故不能推定哪個 RPC 57014、其他四次是否發請求或有無寫入。新輪補採樣與實際 diff；不拿上輪缺資料當成 write failure，也不與主 CSV 重複計數。

離線檢查不代表 production build、真 Auth cookie 相容、PostgREST、PG17、瀏覽器 RAF 或資源尖峰已驗。本版 production 真庫入口仍被既有程式阻擋；owner 尚未授權的 App 路徑不在此工具內修改。

## 本次離線檢查

基準 `0e65c56`；沒有改 App、SQL、RPC 契約、permissions、套件、環境檔或 next.config。指定工作樹及其 ancestors 未找到 AGENTS.md，依 owner spec 執行。未啟動 Docker、Supabase CLI、build、App 或真瀏覽器。

| 命令 | 實際結果 |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npx tsc --noEmit -p scripts/import/p4a2-typecheck.json` | exit 0；補驗新 harness、p-perf 與 Playwright config，未啟動瀏覽器 |
| `npx eslint` 加本輪變更的 14 支 TS/MJS | exit 0，0 errors／0 warnings |
| `npm test` | exit 0；此環境 Node runner 報告 91 個測試檔通過、0 fail／0 skipped；不套用前輪 796 數字 |
| `npm run test:scripts` | 最後 exit 0，215 pass／0 fail／0 skipped；含新增純邏輯 10 項 |
| `git diff --check` | exit 0 |
| `node scripts/import/p4a2-run.mjs --check-production` | 預期 exit 1，`LOCAL_PERF_PRODUCTION_IMPORT_USES_MOCK` |
| `node scripts/import/p4a2-run.mjs --round 200-r1 --out /tmp/p4a2-blocked-check` | 預期 exit 1；兩裝置各六列、全部 stage not_reached，未進入 Docker／Auth／DB |

首次沙箱內 test:scripts 為 194 pass／19 fail（總 213，當時尚未加最後兩案），輸出含 spawnSync／loopback EPERM；同命令取得所需子程序與 loopback 權限後通過，最後版本 215/215。沒有削弱斷言或移除測試。完整 log 暫存在 `/tmp/p4a2-unit.log`、`/tmp/p4a2-scripts-delivery.log`；repo 只保存結果摘要，不納入大型 log。

正式產物 bundle 掃描、next start、真 Auth cookie／localStorage 相容性、瀏覽器重送 Flight 解碼、真庫資料 diff、函式內 read 統計與資源尖峰仍須 coordinator 驗證。production 真庫路徑目前被既有 App 條件阻擋，不能以此離線結果宣稱 section 三實測完成。

## 開發模式診斷（本次授權；不是 production 證據）

這一節獨立於前面的 production 流程。Production 真庫量測仍為 **BLOCKED**，保留原 `blocked.json`／`not_reached` 路徑；沒有改 `localImportEnabled`、`localAuthEnabled` 或環境判斷。以下全部標示 `mode=development-diagnostic`，不能用來滿足 owner spec 的正式建置門檻。

前置條件：coordinator 已完成空間檢查、p up、合成 seed、reviewed SQL apply。這裡不重建、不 seed、不重套 SQL；先證明目前函式是 reviewed 版本。不要執行前面 production 節的 profile-on 或任何 `profile-*`。本流程不使用 `pg_stat_user_functions`，不修改 `log_min_duration_statement`，所以沒有待回復的 statement logging 設定。只允許本工作樹的 p／3200；8 秒 SQL timeout 不變。

**1. 測試終端，保存版本並核對函式。**

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
export P4A2_DEV_OUT=/home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev
mkdir -p "$P4A2_DEV_OUT"
git status --short
git rev-parse HEAD
node scripts/local/perf-sql.mjs --layer p status
node scripts/local/perf-sql.mjs --layer p snapshot
cp .local-supabase/p/perf-snapshots/snapshot.json "$P4A2_DEV_OUT/reviewed-functions.json"
node scripts/local/perf-sql.mjs --layer p profile-off
```

status 必須顯示 `state=applied`；不是 applied 就停止並交回 coordinator，不在此節自動 apply。profile-off 只把先前的 p profiling 關閉；driver 另以 p admin socket 要求 `track_functions=none`，不接受同時開 profiling。每輪還會核對 manifest SHA、live prosrc MD5、完整 function snapshot、PG17、authenticated 8 秒及精確 p 容器／loopback。

**2. App 終端，啟動並將 stdout／stderr 導向有上限的紀錄器。**

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
export P4A2_DEV_OUT=/home/frank/trip-record-handoffs/ai-preview-release/run-20261227-2130/perf-dev
node scripts/local/perf-dev-log.mjs --out "$P4A2_DEV_OUT"
```

此包裝器實際執行固定的 `node scripts/local/perf-layer.mjs --layer p app`，仍是原有 `next dev`。stdout/stderr 由 pipe 導入 `$P4A2_DEV_OUT/next-dev-startup.jsonl`（輪外）與 `$P4A2_DEV_OUT/<round>/next-dev.jsonl`（輪內），每檔最多 1 MiB，不要再用無上限的 `tee`。終端會顯示清除敏感欄位後的輸出；等 Ready 再跑第 3 步。單個輸出 chunk 最多保留 8 KiB，附 `truncated`；完整檔到上限寫 `sampling=capped` 並繼續 drain，缺失部分必須標未知。

若 3200 已由本工作樹啟動，先在**該 App 原終端**正常 Ctrl-C，再用上列包裝器啟動；不對 3000 或其他工作樹送訊號。不要同時啟動第二個 App。`dev-server.json` 記 SHA、工作樹、精確啟動命令、pid、mode，driver 要求相同 SHA／目錄與仍存活的程序。正常結束會移除 marker；若非正常退出留下 marker，coordinator 先查證該 p 程序已停止並保留現有檔案，不盲刪或重用結果。startup 或 round 檔已存在時拒絕覆寫；新診斷使用新的證據根目錄，保留本次全部失敗。

**3. 測試終端，固定順序逐輪執行。**

```bash
export LOCAL_LAYER=p
export LOCAL_APP_URL=http://127.0.0.1:3200
export PERF_MODE=development-diagnostic
export LD_LIBRARY_PATH=$HOME/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=$HOME/.local/share/trip-record-pwlibs/fonts.conf
node scripts/import/p4a2-run.mjs --mode dev-diagnostic --round 200-r1 --out "$P4A2_DEV_OUT"
node scripts/import/p4a2-run.mjs --mode dev-diagnostic --round 200-r2 --out "$P4A2_DEV_OUT"
node scripts/import/p4a2-run.mjs --mode dev-diagnostic --round 200-r3 --out "$P4A2_DEV_OUT"
```

每行獨立執行並記 exit code；不要用 `&&` 讓第一輪性能失敗吞掉後兩輪。round_failed 仍保留當輪兩裝置各六次；隔離／函式版本／App proof 等安全前置失敗時先處理原因，不能繼續操作錯誤目標。driver 自取 `/tmp/trip-e2e.lock`，不要在外面再 flock 同一把鎖；不要並跑 build、profile、其他 E2E 或人工操作 p。沒有 direct RPC/service pass，避免增加這次診斷以外的負載。

| round | 尺寸 | 裝置順序 | 每裝置 |
| --- | --- | --- | --- |
| 200-r1 | 200 | desktop-chromium → mobile-pixel | 首次 1 ＋暖機 5 |
| 200-r2 | 200 | mobile-pixel → desktop-chromium | 首次 1 ＋暖機 5 |
| 200-r3 | 200 | desktop-chromium → mobile-pixel | 首次 1 ＋暖機 5 |

共 36 個 browser attempts，保留所有輪，沒有自動重試或挑選最後成功輪。每個裝置首個樣本只稱首次，不稱冷啟動。保留 A08 原 11 筆、獨立讀取種子、每次等價寫入 fixture、零預選、明確 tick 三筆、收據、DB 恰增三筆、重送完全不變及重載收據斷言。RAF 與 matching action HTTP 維持分列、不加總。未到達 confirm／resend 仍是 not_reached。

**4. 三輪結束後分析，再正常停止該 p App。**

```bash
node scripts/import/p4a2-analyze.mjs --out "$P4A2_DEV_OUT" > "$P4A2_DEV_OUT/analysis.json"
node scripts/local/perf-sql.mjs --layer p status
```

分析只讀輸出，不碰 Docker／App／DB。先核對 `missing=[]` 與 `gaps=[]`（缺檔、少 attempt、採樣失敗或截斷都會列出），逐輪、裝置、stage、first/warm 的 median/max/success/timeout/other/not_reached；超過 5 秒或非成功的 stage 附重疊資源／DB 活動／server output／POST／alert／DB diff。不要把 not_reached 算成寫入失敗。最後在 App 終端 Ctrl-C，只停這個 3200 程序；是否拆 p 由 coordinator 依其他 SQL 工作安排，這一節不自動 teardown。

### 本次新增的證據與限制

- `<round>/<device>/browser-<device>.evidence.jsonl`：獨立保存每個階段的全部 alert `textContent`（包含隱藏技術資料），每個 alert 2 KiB、UTF-8 完整、保留大小／截斷標記，與 Playwright call log 分開；另有 attempt 最終 alert，即使 setup 失敗也留下可用證據。無 alert 記 count=0，不可用記 unavailable。
- 同檔每個 server-action POST 各一筆：局部流水號、stage、時間、status、response body bytes，包含 history 與 APIRequestContext resend；每個 attempt 的 `action_count` 另記總數，matching action count 保持原本語義。沒有 response／大小不可得留 null 與 network_failure／unfinished，不能寫成 0 bytes 或 HTTP 200。只存 metadata，不存 URL、headers、body 或 token。重送 response bytes 是解碼後 UTF-8 大小，與 browser 的 Playwright wire body size 分開解讀。
- 同檔 `db_diff` 在每個量測階段結束後比較 DB，包括失敗；只存各集合 unchanged 與前後 count，不存私人資料列。資料驗收斷言不變。若 snapshot 不可用明記 unavailable；fixture cleanup 不算使用者操作差異。
- `<round>/activity.jsonl`：p 精確容器的 supabase_admin socket，唯讀採樣 active `pg_stat_activity`，目標約 250 ms、非重疊；存 pid、query_start、state、wait_event_type、wait_event、query text 中出現的 app_import_* 函式名稱。**不輸出 query text 或參數。** 每次外部命令最多 2.5 秒，實際頻率由 at/elapsed_ms 判斷，慢採樣與缺口不得冒稱 250 ms 完整覆蓋。
- `<round>/resources.jsonl`：每秒 p 容器 docker stats、host loadavg／meminfo／diskstats delta、DB 等待／鎖；`interval_started_at` 表示磁碟 delta 的區間。每份資源／activity／browser evidence 上限 4 MiB；capped／unavailable 一律是證據缺口。各輪最多約 17 MiB 原始上限（三輪約 51 MiB，另加小型 CSV／analysis）；不產生 trace、影片或截圖，不安裝套件、不建置。
- `round.json` 記 development-diagnostic、SHA、live reviewed MD5、profiling=none，以及 statement logging 未變更。`functions.json` 保存定義及權限；`completion.json` 保存各裝置 exit code。setup 阻塞保留 planned CSV／summary 及 blocked.json，不能當作已量測。
- `analysis.json` 的 `observed_functions` 是該 stage 重疊採樣所見的外層 statement 函式。timeout_candidates 只列 query_start 已接近 8 秒的樣本，**不證明哪個內層函式取消**；PostgREST 外層 prepare 內部 read 無法由 pg_stat_activity 精確分拆。缺直接證據時 attribution／nested_function 保持 unknown。CPU／記憶體／IO 只提供相關時段訊號，不據此自動歸因；host 資源包含其他程序。server logs、sampling 的額外成本也是本診斷結果的限制。

上述 Docker／真庫／App／Playwright 命令由 coordinator 執行；工具工作者只執行離線檢查，不能把離線 doubles 當成本次 real-p 數據。

### 工具工作者的離線檢查（2026-12-27）

工具提交 `31732d2`；下表是實跑結果，不是真 p 效能數據。

| 命令 | 結果 |
| --- | --- |
| `npm run typecheck` | exit 0，無型別錯誤 |
| `npx tsc --noEmit -p scripts/import/p4a2-typecheck.json` | exit 0，涵蓋 browser harness／Playwright config |
| 下列變更檔 ESLint | exit 0，0 errors／0 warnings |
| `npm test` | exit 0，91 passed／0 failed／0 skipped（本輪 Node reporter 的數字） |
| `npm run test:scripts` | 最終 exit 0，228 passed／0 failed／0 skipped |
| `node scripts/import/p4a2-run.mjs --check-production` | 預期 exit 1，`LOCAL_PERF_PRODUCTION_IMPORT_USES_MOCK`；保留 production 邊界 |
| `git diff --check` | exit 0 |

```bash
npx eslint scripts/import/p4a2-run.mjs scripts/import/p4a2-plan.mjs scripts/import/p4a2-diagnostic.mjs scripts/import/p4a2-evidence.mjs scripts/import/p4a2-analyze.mjs scripts/import/p4a2-diagnostic.test.mjs scripts/local/perf-sampler.mjs scripts/local/perf-dev-log.mjs tests/local/p-perf-production.ts tests/local/p-perf.spec.ts playwright.p4a2.config.ts
```

`test:scripts` 首次在沙箱內為 208 passed／19 failed，既有 Node 子程序與臨時 loopback listener 遭 EPERM 阻擋；允許相同離線命令的子程序／loopback 後重跑通過，沒有改斷言或刪測試。新增七個診斷純邏輯測試涵蓋固定計畫、mode／目標邊界、2 KiB 完整 alert／清除敏感欄位、quoted PostgREST 函式名稱、時間區間關聯、DB 差異、App 啟動證據、各輪分析及 CPU／mem／IO／DB wait 投影。現有 production blocker 與收據解析測試仍保留。

未驗證：真 p 的 DB activity query／採樣頻率與額外成本、真 server-action alert／每筆網路 metadata、App log 包裝器與三輪 Playwright 結果、磁碟尖峰，以及 production-build 真庫量測。沒有執行 Docker、Supabase CLI、App、build、真庫或瀏覽器；沒有讀環境檔／credentials，app、SQL、套件與環境檔 diff 為空。AGENTS.md 在本工作樹（含隱藏檔）與上層未找到。
