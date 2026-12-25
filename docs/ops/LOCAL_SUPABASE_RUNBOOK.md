# WSL 本機 Supabase 整合操作手冊

## 2026-12-26：真服務驗證工具

**已在真本機 Supabase 執行**，結果見 [真本機驗收結果](../testing/REAL_LOCAL_RESULTS_2026-12-26.md)。本文件較早段落中的 BLOCKED／未驗證是當時狀態。仍未驗證：真 Google OAuth、Cloudflare R2、實體手機。

Layer C 一鍵入口（前景執行 App；另開 terminal 執行 down）：

```bash
npm run local:up
npm run local:down
npm run local:up
```

`up` 固定 layer C，依序執行 start 內的新建／resume preflight → start → 僅首次 seed → health → App，預設埠 3000；可指定 `--port 3007`，必須符合既有 config 的 auth site URL。`down` 驗證 `/proc` PID、啟動時間及 script path，停止本 wrapper 的 App，再保留資料停止 C stack；不接受 reset。App 正常退出後 process record 會移除。SIGKILL／非 wrapper 啟動的 App 可能需 owner 先停止該 App；down 不會任意殺佔用埠的程序。

首次 seed 只允許 `app_local.installation` 無 seed marker 且 trips 為空。seed 在 Auth 寫入前記錄 `started`，完成後記錄 `complete`。`started`、未知 marker、已有旅程但無 marker 均拒絕自動恢復。既有舊 seed 必須由 owner 明確執行 `local:seed -- --layer c` 才建立新 journal；此命令會明確重設合成密碼，**不應在持久化測試的 down/up 之間執行**。不得以刪除 marker 方式繞過中斷狀態。seed 的既有單一合成密碼檔仍按 layer 檢查；若明確 seed 另一 layer，舊 layer health 會拒絕該不符的密碼檔，而不會暗中重 seed。

API 與 concurrency 不讀 seed 密碼檔：透過本機 status 的服務權限建立每次唯一的 `@example.test` 合成帳號，密碼／token 僅留記憶體。GoTrue password 登入與少量 fixture SQL 都會寫入本機；只有 fixture 自己的 UUID、Storage object paths 會被清理，不清理保留的 Korea 旅程。中斷或服務失聯可能留下合成 fixture，需 owner 檢視，沒有全域掃除。

```bash
npm run local:verify:concurrency -- --layer b
npm run local:verify:api -- --layer b
npm run local:verify:concurrency -- --layer c
npm run local:verify:api -- --layer c
```

Concurrency 每案使用兩個非同步 `psql` 程序，各自 `BEGIN`、`SET LOCAL ROLE authenticated`、`request.jwt.claims`。A 完成真寫入但保留交易，B 執行衝突寫入；A 只在觀察到 B 為 active、等待 Lock，且 `pg_blocking_pids(B)` 包含 A 後才提交。觀測不到等待、psql 錯誤種類不符、最終筆數／版本不符，一律 FAIL。A 僅在觀測階段 reset role，以 connection owner 讀取 wait metadata；業務操作仍以 synthetic authenticated actor 執行。不是靠 sleep 假定重疊，也沒有用人工 advisory barrier 冒充業務鎖衝突。

| 固定 case code | 驗證 |
|---|---|
| `LOCAL_CON_B_TICKET_FIRST_WRITE` | 00600 首次同 ticket/member insert 只有一筆，另一筆 23505 |
| `LOCAL_CON_B_CLAIM` | 不依賴 C migration 的 verified identity 重複 claim，同一原 member UUID |
| `LOCAL_CON_C_LAST_INVITATION_SEAT` | 最後一席，一個 receipt／used_count=1，另一 caller INVITE_FULL |
| `LOCAL_CON_C_PAYMENT_ACCEPT_TWICE` | 同 payment event 兩次 accept，只有一筆支出 |
| `LOCAL_CON_C_CONFIRM_DAY_TWICE` | 同 caller/day 只有一筆該活動 visit |
| `LOCAL_CON_C_TRIP_CAS` | 相同 version 僅一個寫入，另一個 40001 |
| `LOCAL_CON_C_PLAN_SWITCH` | 兩個 plan apply 共用 version，只有第一個採用 |
| `LOCAL_CON_C_COMPLETE_VS_EXPENSE` | complete 保留鎖，expense 等待後遭 lifecycle 拒絕 |
| `LOCAL_CON_C_SETTLE_TWICE` | 相同 settlement key 僅一筆 transfer |

API 的固定 `LOCAL_API_01`–`16` 分別涵蓋 bound UUID、B verified identity claim／C INVITATION_REQUIRED、uninvited 空集合、anon 13 表拒絕、anon Storage、admin/member、跨 circle、private object 拒絕直讀、有效 signed URL、篡改簽名、實際等待到期、cover／lockdown、outsider websocket、participant websocket、ACL/RLS、完整 policy fingerprint 與 publication。Signed URL 用服務權限對本次合成物件簽發，證明 Storage 的簽名與到期；不是 App 媒體 API 或 RC8 R2 的驗收。Realtime 先用 broadcast self-echo + ack 證明 socket 可連線，再訂閱 `trip_itinerary`，對真資料寫入後觀察無 table data；table subscription 可回明確 CHANNEL_ERROR，無回覆 timeout 一律 FAIL。有限觀測窗口為兩秒，另外檢查 publication catalogue 無 public app tables。這十六個自動 case 不取代需要瀏覽器／人工檢查的完整產品矩陣。

### RC8 隔離副本與 password session helper

先由 coordinator 依舊流程 start／seed B；停止佔用 3000 的其他 App，再執行：

```bash
npm run local:rc8
# 可改用另一個已由 owner 準備的乾淨 RC8 source；不會替 owner checkout：
npm run local:rc8 -- --source /absolute/path/to/clean-rc8
LOCAL_LAYER=b LOCAL_APP_URL=http://127.0.0.1:3000 LOCAL_SHOTS=/tmp/local-shots-b npm run test:e2e:local
```

預設來源 `../my-trip-app-wt-rc8`（detached 於 RC8 tag） **唯讀**。啟動器要求 HEAD 等於 `refs/tags/hotfix-1.0-rc8^{commit}` 且 tracked/untracked tree 乾淨，使用現有 isolation copy（排除 dotenv、`.git`、build output）在 `/tmp` 執行，固定 layer B／127.0.0.1:3000，不 patch RC8。來源必須已有 WSL dependencies。2026-12-26 本輪唯讀觀測：HEAD `e70ebabaca8aa64d841ada29170bb74beb7a0488`，peeled tag `881e1cba1128c3e0325f68d7c8707d81e96e991a`，tree 乾淨，故當時 **TAG_MISMATCH，launcher 應拒絕**。沒有修改 sibling 或 tag。

`tests/local/support.ts` 的 `installPasswordSession`／`signIn` 透過 GoTrue password login 的真 session，在 App origin 的 localStorage 安裝 supabase-js 預設 key（127.0.0.1 為 `sb-127-auth-token`）。這是合成 password session 注入，**不是 Google OAuth，也未驗證 Google redirect／provider identity**。需要的 Google verified identity 只在 claim/invite SQL fixture 人工建立並標示 synthetic。RC8 UI 仍是 Google-only。

RC8 `lib/r2.ts` 將 endpoint 固定為 `https://<account>.r2.cloudflarestorage.com`，沒有 local S3 override。故 RC8 圖片上傳、簽名／讀取不能以此本機 stack 驗收；launcher 不提供 R2 credentials、不 patch RC8，隔離 harness 拒絕外連。B 瀏覽器套件覆蓋登入 session、旅程、行程新增、memo、expense、ticket link、reload、登出／換帳號隔離與 mobile BottomTabs。

### K01–K03 與 stack restart persistence

```bash
# terminal A：保持執行
npm run local:up
# terminal B：同一 checkout
LOCAL_LAYER=c LOCAL_APP_URL=http://127.0.0.1:3000 LOCAL_SHOTS=/tmp/local-shots-c npm run test:e2e:local
npm run local:down
# terminal A 再執行 npm run local:up，等 App 可用後，terminal B：
LOCAL_LAYER=c LOCAL_SUITE=persistence LOCAL_APP_URL=http://127.0.0.1:3000 LOCAL_SHOTS=/tmp/local-shots-restart npm run test:e2e:local
```

專用 `playwright.local.config.ts` 僅接受明確 loopback `LOCAL_APP_URL` 和 `LOCAL_LAYER=b|c`，workers=1、serial、retries=0、沒有 webServer，**不會啟動或重用 mock server**。每個功能截圖寫入必要的 `LOCAL_SHOTS`；沒有 page.route/mock responses，CDP 僅拒絕外部 HTTP，實際本機請求不改寫。瀏覽器使用全新 context，不讀 owner profile。

`korea.spec.ts` 建立唯一旅程和兩個 synthetic participants，日期以 Asia/Seoul 的執行日為準、base KRW。K01 UI 新增候選、雙人投票、兩方案與選用；K02 票券與私人座位、today card、KRW 支出與兩次確認足跡；K03 清帳、完成、封存、附原因重開，包含 reload 和登出／登入。旅程、帳號與資料**保留給 owner**，失敗途中也不自動刪除。每次重新跑 Korea 會另建旅程；請保留舊 marker，避免失去其對應關係。

完整成功後寫入 `test-results/local-korea-marker.json`（可用 `LOCAL_MARKER=/absolute/path/marker.json` 改位置），只有 synthetic IDs/email、預期名稱、時間與資料 fingerprint，沒有密碼／token。`persistence.spec.ts` 必須獨立執行，要求 `pg_postmaster_start_time()` 晚於 marker；比較相同資料 UUID／內容 fingerprint、方案／投票／支出／足跡／狀態事件數量，重新登入並查 UI。它會為 marker 指定且帶 `synthetic:true` 的合成帳號重設一次隨機 password，以便重新取得 GoTrue session；不更動旅程業務資料，也不重新 seed。尚未跑過真 stack，不能預先標示持久化 PASS。

### WSL2 NAT → Windows localhost（僅 code/docs 靜態確認）

App 命令固定 `--hostname 127.0.0.1`，API/DB 固定 B 55421/55422、C 55521/55522，start 驗證所有實際發布 bindings 都為 127.0.0.1。瀏覽器 public Supabase URL 也是 `http://127.0.0.1:<API port>`；ALLOWED_ORIGINS 含 App 的 localhost 與 127.0.0.1。由 Windows 開 `http://localhost:3000`、API `http://localhost:55521/auth/v1/health` 的設計條件一致，沒有要求 LAN bind。

**假設** WSL2 為 NAT、Windows/WSL 的 localhost forwarding 已啟用且適用 Docker 發布的 loopback port，Windows 沒有相同埠 listener、VPN／防火牆未攔截；localhost 的 IPv4 forwarding 正常。若 localhost 優先走 IPv6，另試 `http://127.0.0.1:3000` 及 API IPv4 位址。這是程式碼／既有文件推論，未讀 Windows 設定、未從 Windows 瀏覽器實測，**可達性仍未驗證**。若不通，由 owner 檢查 forwarding／埠衝突，不自動改成 0.0.0.0 或新增 portproxy／防火牆規則。

### 本輪離線檢查結果（wt/local-verify，未提交）

| 命令 | 最終結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `npx eslint .` | exit 0；0 errors，5 個既有 no-img-element warnings |
| `npm run test:scripts` | exit 0；160 passed、0 failed、0 skipped；包含 9 個新增 verification tests |
| 三個 local suite 的 Playwright `--list` | 離線 unit test 逐一驗證 RC8／Korea／persistence 各載入一個 test，未啟動 App／查詢 status |
| `git diff --check` | exit 0 |

初次 script tests 在受限沙箱失敗，包含 subprocess／loopback listen 的 EPERM；在允許這些離線測試能力的環境重跑後通過，沒有略過或刪弱既有測試。完整 tsc 曾抓到新增 JS helper 的 inferred types，Playwright `--list` 曾抓到 CJS config 載入 ESM CLI 的 import.meta 問題，均修正後重跑。上述沒有執行 Docker start/stop、真服務 verify-api／verify-concurrency、瀏覽器 test body、Korea restart、RC8 啟動或 Windows 可達性驗證，這些全數維持 **UNVERIFIED**；RC8 此來源另有上述 tag mismatch 與固定 R2 endpoint 限制。

2026-12-25。Owner Plan B：不建立雲端 staging。此流程只使用合成資料與本機 Docker volumes；不讀取任何真實 `.env*`、私人備份或 browser profile，不連線正式 Supabase／R2／Google／Vercel。規格依據：§1.1–1.3、§2.1、§7.2、§8、§10 A/K、§11.1；八表形狀以 [SCHEMA](../database/SCHEMA.md) 為準。

（2026-12-25 歷史狀態）本次狀態為 **IMPLEMENTED／離線單元與 PGlite 驗證**。Docker socket 尚未授權給目前使用者，真 GoTrue／PostgREST／Storage S3／WAL／瀏覽器持久化 **BLOCKED**。PGlite 不代表 Supabase 服務已驗收。[雲端 staging 矩陣](STAGING_ACCEPTANCE_MATRIX.md) 保留歷史，沒有因本機測試改成 PASS。

## 沒有 Docker 時：模擬模式

Plan B v2 的可操作入口為 **SIMULATION**，不需要 Docker、Supabase stack、帳密或任何環境檔。先使用既有 WSL dependencies 與已安裝 Chromium；WSLg 必須提供 `DISPLAY` 或 `WAYLAND_DISPLAY`，否則腳本以繁中訊息及非零狀態退出。此 WSL 的 Chromium 另需指定共享程式庫路徑：

```bash
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run demo:mock
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run demo:mock -- --mobile --as beta
```

開啟的是 Playwright library 管理的 headed Chromium 無痕視窗，不是測試 runner，也不會載入既有 browser profile。`--mobile` 使用 iPhone 14 viewport／觸控參數，仍為 Chromium，不代表 iOS Safari 或實機驗收。若 Chromium 未安裝，啟動會失敗並清理伺服器；此命令不自動下載瀏覽器。

頁面頂部持續顯示：**「模擬模式：資料只存在這個視窗，關閉即消失；不代表真實資料庫已驗證」**。使用上方「切換合成帳號」或起始參數 `--as alpha|beta|guest|outsider`；甲為主辦人、乙為跨組同行、guest 為單次旅伴、outsider 未受邀。另保留未綁定成員。切換帳號保留本次合成資料，重新啟動則重新 seed。

手動操作：首頁開「合成韓國行 K01–K03」→ 規劃頁看同名分店候選、投票、A/B 方案 → 票夾看 TPE→ICN 航班與兩段多晚住宿 → 記帳看 KRW/TWD 分幣、缺匯率提示 → 行程／足跡／完成及封存。這些資料支援 K01–K03 操作演練，但不代表整份 K 矩陣通過。所有現有功能旗標開啟，未接真 adapter 的功能仍遵循既有 stub／blocked 行為。

沿用 `tests/e2e/mock-backend.ts` 的 fixtures／route handlers、`start-e2e-server.mjs` 隔離副本與伺服器離線 harness。瀏覽器外部 HTTP、popup 與非 HMR WebSocket 均阻擋；未知本機 origin 亦拒絕轉送。Google、地圖圖磚、外部票券連結不能實際開啟，媒體只是合成圖片回應。真實環境檔、憑證及正式服務均不使用。

關閉主視窗或 Ctrl+C 會停止 browser／server，移除 demo 專用暫存副本；沒有持久化資料、DB migrations 或 Docker 操作。**模擬成功不可登記為持久化成功、真 RLS／Auth／S3／Realtime 驗證成功。** 真服務與持久化仍等 Docker 權限解除後，依下方流程驗收（規格 §10 K01–K03、§11.1）。

自動 headless smoke（含啟動、banner、網路 guard、帳號切換、關窗清理）：

```bash
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu TRIP_E2E_PROJECTS=demo-smoke npm run test:e2e -- --project=demo-smoke
npm run test:e2e:clean
```

### 模擬入口驗證紀錄（2026-12-25）

起點 `67bf1ea`，`feat/korea-upgrade-phase-1`，變更未提交。依序執行，e2e workers=1；各旗標伺服器分批啟動，避免同時編譯多份 App。每條下表 e2e 命令均有前綴 `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu`。

| 命令 | 最終結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `npx eslint .` | exit 0；0 errors、5 個既有 no-img-element warnings |
| `npx eslint tests/e2e/demo-mock.spec.ts` | exit 0；0 errors、0 warnings |
| `npm test` | exit 0；720 passed、0 failed、0 skipped |
| `npm run test:scripts` | exit 0；151 passed、0 failed、0 skipped；含缺少 display 時非零退出 |
| `npm run test:db` | exit 0；188 passed、0 failed、0 skipped；PGlite 合成資料，不是 Docker Supabase |
| `TRIP_E2E_PROJECTS=desktop-chromium,mobile-pixel,mobile-iphone npm run test:e2e -- --project=desktop-chromium --project=mobile-pixel --project=mobile-iphone` | exit 0；221 passed、4 既有裝置條件 skipped |
| `TRIP_E2E_PROJECTS=phase1-management npm run test:e2e -- --project=phase1-management` | exit 0；24 passed |
| `TRIP_E2E_PROJECTS=currency-mobile npm run test:e2e -- --project=currency-mobile` | exit 0；1 passed |
| `TRIP_E2E_PROJECTS=travel-mobile,travel-desktop npm run test:e2e -- --project=travel-mobile --project=travel-desktop` | exit 0；10 passed |
| `TRIP_E2E_PROJECTS=ai-import-mobile npm run test:e2e -- --project=ai-import-mobile` | exit 0；1 passed |
| `TRIP_E2E_PROJECTS=demo-smoke npm run test:e2e -- --project=demo-smoke` | exit 0；1 passed（最終 wrapper 修正後重跑） |
| `npm run test:e2e:clean` | exit 0；移除所有該 checkout e2e／demo 快照及 Playwright artifacts |
| `git diff --check` | exit 0 |

最終 e2e 合計 **258 passed、0 failed、4 skipped**。四個 skip 為原有裝置條件：桌面兩個手機專用案例、兩種手機各一個滑鼠拖曳案例；沒有新增 skip 或弱化斷言。既有 e2e 生成的三張截圖差異已還原，不納入本次變更。

開發檢查曾發現 `test:scripts` project 計數斷言未同步（150/151），現更新為九個 project 並新增 demo 分流斷言，重跑 151/151；完整 tsc 曾抓到 smoke wrapper 環境缺少 `NODE_ENV` 型別，補固定 `test` 後重跑通過。smoke 初期 CLI ESM 載入在案例執行前失敗，現以環境白名單的原生 Node 子程序執行同一 launcher，避免測試 runner 改寫 CLI 模組；未刪改既有測試來繞過錯誤。

smoke 證據程式：`scripts/demo/smoke.ts`，涵蓋 banner、外部 fetch／popup／未知 loopback origin 阻擋、四帳號切換、候選／兩方案／航班／兩住宿／未綁定成員、KRW/TWD、BottomTabs、表單位置，以及關窗後 browser disconnected／server 埠關閉／demo 暫存目錄不存在。WSLg 人工操作與 Ctrl+C 尚未人工驗收；本次採 headless 自動驗證。Docker socket 仍待 owner 授權，未執行真 Supabase start／seed／health 或持久化驗收；沒有連線正式服務、部署或套 SQL。

本次檔案範圍：`package.json`、`playwright.config.ts`；`scripts/demo/{package.json,mock.mjs,launcher.ts,session.ts,smoke.ts,mock.test.mjs}`；`scripts/dev/{e2e-servers.mjs,e2e-servers.test.ts,start-e2e-server.mjs,clean-test-artifacts.mjs}`；`tests/e2e/{mock.ts,mock-backend.ts,phase1-rpc.ts,demo-mock.spec.ts}`；本 runbook。決策依據：§10 K01–K03／B03／B10–B11／C05 的合成演練，以及 §11.1 的驗證層級與模擬邊界；不變更 production schema 或八表 reconciliation。

## Owner 起跑

在此 WSL checkout 執行；使用既有 WSL node_modules，Supabase CLI 必須為 3.8.0，需有 `docker`、`psql`、`df`。Docker socket 權限必須由 owner 自行授予；腳本不執行 sudo、不變更 groups/socket/daemon。未通過 preflight 不執行 start。

```bash
npm run local:preflight -- --layer b
npm run local:start -- --layer b --port 3000
npm run local:seed -- --layer b
npm run local:health -- --layer b
npm run local:app -- --layer b --port 3000
```

在瀏覽器開啟 `http://127.0.0.1:3000/login`。登入區標籤為「本機測試登入（合成帳號）」。請由 owner 在本機編輯器開啟被 Git 忽略的 `.local-supabase/credentials.local.txt` 取得本次隨機密碼，勿貼入對話、logs 或 Git。腳本不輸出密碼；檔案權限固定 0600，不儲存 API/service/S3 keys。health 只讀取此生成的合成密碼檔；不讀其他憑證。

合成登入帳號：`owner.demo@example.test`（B admin／C platform owner）、`alpha.demo@example.test`（甲圈）、`beta.demo@example.test`（乙圈）、`claim.demo@example.test`（未綁定認領案例）、`guest.demo@example.test`（C 單次同行）、`outsider.demo@example.test`（未受邀）。所有帳號使用本次檔案內的密碼。不要輸入真實 Google 帳號。Google 按鈕保留，但本機沒有 Google provider，點擊不能完成 OAuth。

`local:seed` 透過 GoTrue admin API 建立或更新這六個帳號，每次重新產生密碼，會改變這些 fixtures 的狀態；不適合保存手工修改 fixture 的權限狀態。檔案記錄最後 seed 的 layer，切換 B/C 後須在該 layer 重跑 seed，health 會拒絕讀錯 layer 的檔案。未綁定成員仍保留，並有第二位待邀請成員。沒有把文字 payer/participants 轉成身分 FK。

C 使用獨立 workdir／volumes，可將以上所有 `--layer b` 換成 `--layer c`。需要同時跑兩個 App 時，C 自第一次 start 起就指定另一個 `--port 3001`，app 也指定相同埠；既有 workdir 不允許改 port/config，需先明確 reset。

## 隔離與啟動順序

| 項目 | B | C |
|---|---|---|
| project_id／專用 bridge | trip-record-local-b | trip-record-local-c |
| workdir | .local-supabase/b | .local-supabase/c |
| API | 127.0.0.1:55421 | 127.0.0.1:55521 |
| Postgres | 127.0.0.1:55422 | 127.0.0.1:55522 |
| 保留 port 範圍 | 55420–55429 | 55520–55529 |
| SQL manifest | hotfix_baseline.json | upgrade.json |

工作目錄只有生成的 `supabase/config.toml` 與空 migrations，migrations/seed 均 disabled，沒有 seed 路徑，不複製 repo SQL 到 CLI migrations。不執行 link/db push。CLI 3.8.0 對生成 TOML 的離線解析已抵達 Docker inspect 階段，因 socket permission denied 停止；不代表已啟動容器。

Auth 僅此兩個本機 instance 啟用 email/password provider，關閉公開 signup，site_url 精確指向本機 App，沒有外部 provider；正式環境仍為 Google-only，正式設定未變更。App 只有在 `NEXT_PUBLIC_LOCAL_AUTH=1`、Supabase host 為 127.0.0.1/localhost、非 production 時顯示與允許 password login。部署 guard 與 Next config 會拒絕錯誤搭配。

CLI start 排除 studio、postgres-meta、logflare、vector、edge-runtime、imgproxy、mailpit、supavisor；保留 Postgres、GoTrue、PostgREST、Kong、Storage、Realtime。使用只發布 127.0.0.1 的專用 bridge，再檢查實際 Docker bindings；不符即 stop 該 project。preflight 檢查目前使用者 socket access、CLI、psql、free ports、RAM（總量至少 4 GiB、可用至少 2 GiB）、`df /mnt/d`（50 GiB reserve 加 10 GiB 映像預算），只報本專案既有 containers 數量，不清理它們。

`local:start` 驗證 manifest SQL SHA256，逐檔記錄成功與檔名。B：prerequisites、reconciled baseline（含六個 legacy anon policies）、legacy ACL/publication fixture、production-shaped Storage fixture，接 urgent itinerary publication drop → 00100 → 00500 → 00600 → 00200。需 optional 00400 時，在首次 start 加 `--optional-realtime`，插在 00600 後、00200 前。永不自動套 hotfix 00300 或移除 lockdown。

C 直接使用累積 upgrade manifest，接 Phase 1 membership、0005–0009、Phase 2 currency/bookings、Phase 3 ledger。沒有另抄累積清單。先完成 C schema 再 seed，C fixtures 明確指定 active/unbound、群組 admin、organizer、participant、one_off；不偽造歷史 legacy snapshot。這是新合成 fixtures 的關係，不代表任何真實成員權限。

SQL 只用 CLI status 記憶體內取得的精確本機 DB URL，透過 psql 環境與 stdin 傳入，不出現在 argv/log。每檔維持 manifest transaction 設定。失敗停在檔名前綴，保留 volumes 與 `.local-supabase/<layer>/apply.json`；不盲目重套已成功 baseline。請修正原因，必要時明確 reset 後重建。成功標記與 DB 安裝紀錄不符、manifest/config 漂移都拒絕 resume。

App 透過既有 isolated workspace runner 啟動，從白名單注入本機 URL/anon key/S3 keys，清除繼承的雲端環境，永不載入 checkout 的 `.env*`。伺服器網路 harness 限制 loopback；C 啟用既有 feature flags；AI 匯入使用本機合成 adapter，維護 adapter 仍維持原有 blocked/stub 行為。AI 匯入 SQL 預設停用，只在 local-start 完整套用 C 後開啟私有 kill switch，詳見 [ImportService](../ai-import/IMPORT_SERVICE.md)。本輪僅離線驗證，真服務仍待 Docker 可用後驗收。

## 本機媒體與模擬邊界

R2 client 可在明確 local auth 模式使用 `R2_ENDPOINT_OVERRIDE=http://127.0.0.1:<api-port>/storage/v1/s3`，僅允許與本機 Supabase 相同 origin、固定 S3 path、`trip-photos-local` bucket、非部署環境。採 path-style／local region；沒有 override 時既有 R2 行為不變。只從本機 status 記憶體取得 S3 access keys。

seed 以 local Storage admin API 建立 private bucket，再透過 S3 client 寫入三張微型 PNG 原圖與三張 WebP 縮圖；photo rows 指向相同合成 keys。額外 restrictive policy 禁止 anon/authenticated 直接取得此 bucket，避免舊 permissive policies 外洩；App 必須先經現有授權 route 再簽 URL。既有 trip-photos/trip-covers lockdown 完全保留，封面 Storage 上傳仍受原 lockdown 限制。

**S3 真服務相容性：2026-12-26 已用本機 Storage 驗證上傳、縮圖、影片播放與簽名拒絕；以下為先前狀態**：目前只驗證 SDK test double 接收到本機 path／合成 bytes、簽名保持 loopback origin 與 900 秒 TTL；未驗證服務接受簽名、CORS、跨 bucket policy、真上傳下載或刪除。若 status 沒有 S3 keys，seed 明確輸出 BLOCKED，不退回雲端。本機未安裝 ffmpeg，未提供影片 fixture，video 驗收亦 BLOCKED；沒有產生假 mp4。

`claim.demo` 的 `auth.identities` 額外加入 **SIMULATED GOOGLE IDENTITY**，`email_verified=true`，只供 B hotfix verified-email claim 測試。它透過本機 password login 建立 session，不是 Google OAuth；一般 email 帳號沒有 google identity。C 不會因此繞過邀請流程，claim 應回 INVITATION_REQUIRED。不要將模擬結果記成真 Google OAuth PASS。

## Health 與驗收

`local:health` 的 catalog 查詢採 read-only 交易設定，檢查 13 原表 RLS、publication 無 public app tables、B/C 完整 policy fingerprints 與 fixture counts；透過真 anon PostgREST 逐一要求 13 表回 401/403；再用 alpha/beta 真 GoTrue password sessions 驗證 own trips/itinerary 有資料、foreign 為空，最後僅登出 health 自己的 sessions。不輸出 rows/token/密碼。Auth login/logout 必須建立／撤銷自己的 session，故「read-only」是指業務資料與 catalog，不代表 Auth session 表完全不變。

取得 Docker socket 權限後，owner 須執行：start → seed → health → app；用 UI 新增一筆合成內容，停止 App/stack，重啟後確認該筆仍存在。另測單次同行、unbound claim、登出換帳號、照片原圖／縮圖讀寫、三主題與 mobile BottomTabs、Realtime 重連不洩漏。health 只覆蓋所列 caller probes，不代表完整 §10 矩陣、真 Google OAuth、WAL/websocket 或實機驗收。

## 停止與重建

先 Ctrl+C 停 App，再執行：

```bash
npm run local:stop -- --layer b
npm run local:start -- --layer b --port 3000
npm run local:app -- --layer b --port 3000
```

普通 stop 保留該 project 的 Docker database/Storage volumes，因此資料、Auth users 與 objects 可持續存在；App 的 `.next` cache 不作資料儲存。不要把 volumes 當備份。

需要捨棄該 layer 的全部合成資料時明確執行：

```bash
npm run local:stop -- --layer b --reset
npm run local:start -- --layer b --port 3000
npm run local:seed -- --layer b
```

`--reset` 對固定 project 的 CLI stop 使用 `--no-backup`，刪除該 workdir 與該 layer 的合成密碼檔。永不使用 global prune、stop --all、不碰另一 layer 或其他 Docker projects。專用 bridge 保留供該 project 重用。沒有自動 commit/push/deploy。

## 本次離線驗證紀錄

2026-12-25，`feat/korea-upgrade-phase-1`、起點 `e794b87`，全部變更未提交。

| 命令 | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx eslint .` | exit 0；0 errors、5 個既有 no-img-element warnings |
| `npm test` | exit 0；68/68（既有 runner 按測試檔計數） |
| `npm run test:db` | exit 0；110/110，含新增 B/C 套用後 seed 重跑案例 |
| `npm run test:scripts` | 最終 exit 0；150/150 |
| `node --experimental-strip-types --test --test-isolation=none scripts/local/local.test.mjs` | exit 0；9/9，含 S3 test double |
| `node --test --test-isolation=none tests/db/local-supabase.test.mjs` | exit 0；2/2，另補 C 單次同行與 B/C 模擬 claim 正負例 |
| `npm run local:preflight -- --layer b` | exit 1；Docker socket／container inventory BLOCKED，其餘 CLI、psql、D: reserve、RAM、ports PASS |
| `git diff --check` | exit 0 |

腳本測試第一輪在沙箱為 exit 1、138/149，Node `spawnSync` 回報 EPERM；未修改／略過測試，在允許子程序的環境重跑 149/149，新增 S3 test double 後最終 150/150。preflight 的沙箱版亦會被子程序／listen 限制誤擋；上表記錄允許本機唯讀探測後的結果。當時 D: 可用約 74 GiB、RAM free 約 8 GiB；這不是下次啟動的容量保證。

沒有執行真 Docker start／seed／health／App、e2e、build 或任何正式服務操作。CLI TOML 解析檢查只到未授權 socket 的 inspect 錯誤；未下載映像、未啟動／刪除容器、未變更權限。三主題／mobile／實際持久化與 S3 CORS／影片仍待 owner 整合驗收。
