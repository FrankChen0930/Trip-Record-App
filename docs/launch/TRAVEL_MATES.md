# Travel mates — Stage 1 + Stage 2 本機交付

2026-12-29，`feat/travel-mates`。已讀主工作樹 AGENTS.md、完整 travel-mates-spec.md 與 Stage 1 報告。僅此工作樹、合成帳號／資料；沒有 push、部署、讀取 dotenv、遠端遷移或正式資料操作。

本輪三項修正（2026-12-29）：離線 UI fixture 明確宣告 `window.mutations`、API 參數、Snapshot 及 Link props 型別；新增以 production tsconfig 做 strict semantic checking 的回歸測試。SQL／client 的分隔式電話門檻由 8 碼改為至少 7 碼，保留連續 7 碼規則；涵蓋「電話 555-1234」、空白、點、括號、斜線及加號，且經寫入 RPC 確認拒絕時歷史不增加。日期 `2027-01-15`、當地時間 `14:30` 在結構化欄位通過，公開航班名稱 `BR 158`／既有標準航班號 `BR158` 通過；合法住宿金額仍由原資料保留、共享摘要 allowlist 不複製，介紹中的貨幣金額繼續拒絕。OAuth metadata 與 resource discovery 都以既有 `proposalsAvailable()` 的 06 capability 判斷 `get_shared_summary`，獨立於 write flag；新增測試涵蓋 migration 有／無、DB error、writes 開／關。

| 本輪指定驗證 | 精確結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `node --experimental-strip-types --test --test-isolation=none features/travel-mates/*.test.ts lib/ai-connect/*.test.ts lib/ai-ops/*.test.ts lib/authz/*.test.ts` | **376 pass / 0 fail / 0 skip** |
| `DB_TEST_TRAVEL_MATES=1 node --experimental-strip-types --test --test-isolation=none tests/db/travel-mates.test.mjs` | **16 pass / 0 fail / 0 skip**；PGlite 的競爭測試保留既有順序驗證／診斷，真實競爭由下一列證明。 |
| `sg docker -c 'node scripts/local/test-db-real.mjs travel-mates ai-create ai-production'` | **56 pass / 0 fail / 0 skip**：mates 16、create 21、production 13、legacy 6；四項 PG17 mates 競爭 marker 與 AI create marker 齊全。首次 sandbox 呼叫因 audit interface 退出，提升權限後同一命令 exit 0。 |
| `node --experimental-strip-types --test --test-isolation=none scripts/prod/upgrade.test.mjs` | **13 pass / 0 fail / 0 skip**；manifest seal 通過，01–05 SHA 未變。 |
| CLEAN `git archive HEAD` export → `npm ci` → placeholder-only `npm run build` | **全部 exit 0**；完整 Next TypeScript 檢查及 **19/19** 靜態頁面生成通過。獨立安裝 node_modules，無 symlink。sandbox 首次 compile 超過三分鐘無輸出，終止為 exit 143；重新乾淨匯出並提升權限後通過。匯出目錄測後移除。 |
| 變更 TS／TSX／MJS 的 ESLint、`git diff --check` | exit 0，零診斷 |

乾淨匯出建置命令（僅本機，無 dotenv 或遠端服務）：

```sh
rm -rf /tmp/claude-1000/s/158105110457/scratchpad/bx2 && mkdir -p /tmp/claude-1000/s/158105110457/scratchpad/bx2 && git archive HEAD | tar -x -C /tmp/claude-1000/s/158105110457/scratchpad/bx2
cd /tmp/claude-1000/s/158105110457/scratchpad/bx2
npm ci
NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder npm run build
# 回到原工作樹後移除匯出
rm -rf /tmp/claude-1000/s/158105110457/scratchpad/bx2
```

新增測試先在舊碼重現 fixture、電話與 discovery 失敗；PGlite 舊 SQL 為 14 pass / 2 fail（7 碼電話接受及 RPC 未拒絕），修正後如上。下方 Stage 1／2 表格保留先前驗收紀錄，本輪精確結果以上表為準。

| 入口（分別驗收） | 實作與本輪證據 |
|---|---|
| 手機直接編輯 `/trip/[id]` | 認領、改派、狀態、共享摘要預覽及復原；離線 Chromium 三主題、390px／1280px 通過。DB 測 manual 重送、取消、復原、撤銷／跨帳號；PG17 兩 backend 同版本只成功一筆。 |
| 貼上 AI 文字 | 原項目比對、同名必選、差異預覽；不新增飯店。瀏覽器驗證套用、取消與帳號切換清除預覽；PGlite 驗證 replay／undo；PG17 另以 paste origin 執行兩 backend 版本競爭。 |
| WebMCP（登入後旅程頁） | `get_shared_summary`、`list_assignments`、`propose_shared_update`；沿用頁面 session，提案只回 ID／App 預覽連結。5 個 fake API unit tests 涵蓋 navigator 註冊／provideContext、缺席／拋錯、清理、跨帳號及 in-flight 拒絕；App 提案另經 PGlite／PG17 驗證 replay、競爭、cancel、undo、proposer-only。沒有 ChatGPT 桌面實機驗收。 |
| 遠端 MCP／HTTP | 同一 SharedOperations service；新 scopes、backend-ready discovery、單趟四操作預設及收合進階設定。Operations／MCP unit、真實 resolver + OAuth + MCP handler 的 PGlite／PG17 整合通過；提案不直接寫入，App 本人確認後 `source=ai`，可復原。涵蓋 replay、競爭、cancel、undo、跨帳號、撤銷、refresh 不擴權，舊 grants 不因新預設啟用而被替換。 |

DB/auth 修正：接受邀請先取成員鎖，再檢查邀請與邀請者資格。PG17 證明接受端等待停權交易、提交後拒絕且不消耗邀請；暫時還原舊順序時，新增測試確實失敗（14 pass / 1 fail，Missing expected rejection），已恢復修正。機場限 3–4 英文字母、航廈限 8 英數字；共享文字拒絕分隔式電話、email、護照樣式、訂單／訂位／付款與貨幣金額、長代碼。客戶端提供相同早期驗證，伺服器在保存提案／歷史前再次驗證；拒絕案例確認歷史筆數不變。

| 先前 Stage 1／2 檢查 | 精確結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| 受影響 Node suites + session boundary/mutations + real runner + manifest tests（下方命令） | **425 pass / 0 fail / 0 skip** |
| PGlite travel-mates + AI 核心（下方命令） | **69 pass / 0 fail / 3 skip**（72 total；既有 PG17-only 案例） |
| 其他 AI DB：ai-connect、ai-gateway-drafts、ai-ops-draft | **11 pass / 0 fail / 1 skip**（既有 PG17-only 案例） |
| `sg docker -c 'node scripts/local/test-db-real.mjs travel-mates ai-create ai-production'` | **55 pass / 0 fail / 0 skip**：mates 15、create 21、production 13、legacy 6 |
| PG17 必要競爭證據 | `PG17_MATES_TWO_BACKENDS_ONE_VERSION_CONFLICT`、`PG17_MATES_SUSPENSION_THEN_ACCEPT_REFUSED`、`PG17_MATES_AI_PROPOSALS_ONE_VERSION_CONFLICT`、`PG17_MATES_REMOTE_ONE_VERSION_CONFLICT`；runner 缺任何一項即失敗。既有 AI create 多 backend 證據亦通過。 |
| 離線 Chromium | PASS；三主題、手機／桌面、直接編輯／貼上／AI 預覽取消確認／帳號切換、敏感文字及 normalized URL；阻擋所有外部請求。Next Link 使用 harness 替身，未啟動 Next。 |
| 全部變更 TS／TSX／MJS 的 ESLint、`git diff --check` | exit 0，零診斷 |

```sh
node --experimental-strip-types --test --test-isolation=none features/travel-mates/*.test.ts lib/ai-connect/*.test.ts lib/ai-ops/*.test.ts lib/authz/*.test.ts features/invitations/*.test.ts features/auth/sessionBoundary.test.ts features/auth/sessionMutations.test.ts scripts/local/test-db-real.test.mjs scripts/prod/upgrade.test.mjs
DB_TEST_TRAVEL_MATES=1 node --experimental-strip-types --test --test-isolation=none tests/db/travel-mates.test.mjs tests/db/ai-create.test.mjs tests/db/ai-production.test.mjs tests/db/ai-production-legacy.test.mjs tests/db/ai-ops.test.mjs tests/db/ai-ops-write.test.mjs
node --experimental-strip-types --test --test-isolation=none tests/db/ai-connect.test.mjs tests/db/ai-gateway-drafts.test.mjs tests/db/ai-ops-draft.test.mjs
LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=/home/frank/.local/share/trip-record-pwlibs/fonts.conf node scripts/local/test-travel-mates-ui.mjs
```

核心 production AI suites 安裝 01–06，既有五項讀取與四項已開放提案保留覆蓋。Prototype confirmation suites 保留原本隔離 schema，避免與 production 同名 schema 重複安裝；其原有測試另行通過。

**遷移／回復**：06 尚未套用任何遠端，已直接修訂並 reseal manifest；01–05 完全未動。先有既有 membership rollout 及 AI 01–05，再安裝 `supabase/production/ai/06_travel_mates.sql`。SHA-256：`96889e3c55ee07fbc90e1131544ed5036fd217bcbc22c5ea91ead8407b2dfd08`。重跑無害。06 rollback 刪除此功能摘要／歷史／提案／RPC、撤銷未用邀請與新協作 scopes、還原原 activation／discovery routine 和 grant constraint；已加入成員及原 bookings 保留。正式回復前需另行核准並備份共享資料，本輪未操作遠端。

**限制**：公開網站只接受 HTTPS origin、2–4 labels；拒絕長字串／混合英數／混合大小寫／hex／UUID 樣式 labels、憑證、query、fragment 及管理路徑，確認預覽顯示 normalized link。這是保守啟發式，短而像正常名稱的 bearer host 或偽裝文字仍可能漏判，不會抓取網址驗證。Google Maps 只接受指定 public search/place 路徑。提案 24 小時過期，cancel 只更新提案狀態、不寫共享項目／歷史；只有提出者可確認，undo 不能覆蓋後續版本。離頁／帳號切換清除本地工具與草稿關聯，伺服器 pending proposal 仍受原帳號／資格及期限限制。主要安排者不改 organizer 管理權，分工不推定訂票／付款人。

**最短本人實測（另行授權 rollout 後）**：建立者發兩條不同邀請，兩位朋友用各自 Google 帳號加入；一人手機認領航班，另一人貼上原住宿狀態並確認；提出一筆 AI 共享住宿更新、在 App 預覽取消，再重提確認並復原；切換帳號確認舊預覽失效。可用遠端客戶端才選「只協作這趟旅程」，檢查僅單趟四操作；支援 WebMCP 的平台才檢查工具。真實 Google signup／朋友帳號、ChatGPT／Claude 或網站存取提示均未實測。平台草案已變更：保留題目要求的 navigator.modelContext，另偵測 [2026-12-24 draft](https://webmachinelearning.github.io/webmcp/) 的 window.toolManager；不支援時照常使用表單／貼上。

ChatGPT 同步契約、JSON Schemas、pending response、scopes 與錯誤碼：[TRAVEL_MATES_TOOLS.md](TRAVEL_MATES_TOOLS.md)。

本輪邏輯提交：`132574e` DB/auth 修正；`07ff77f` server／remote tools／OAuth；`10087ce` App／WebMCP；後續文件提交記錄本報告。所有提交僅存在本機分支。
