# Unified disposable p demo 驗收結果

2026-12-29 · `feat/unified-round` · mobile-first UI polish · 真實本機 Supabase Auth、PostgreSQL 17、Next App（3200）、HTTP 與 MCP。

最終完整 demo：**exit 0，23 PASS、0 FAIL**。每次完整執行都先以 `perf-layer.mjs --layer p teardown` 清除 p，再 `up`；最後停止此次啟動的 App，再 teardown p。最終執行 D: 起點 **67.29 GiB**、最後斷言 **67.26 GiB**，每個驗收步驟前均檢查 >= 50 GiB。

本輪只調整 UI、顯示格式、相關測試與取證腳本，沿用既有主題、元件與 tokens；沒有修改業務規則、權限、API 或 SQL。沒有操作 layer C、port 3000、其他專案容器、docker prune、正式資料、部署或 push。這是合成的 Sites／Claude client，不代表外部平台上線驗收；Auth 及 App API 均為本機實際服務，沒有 mock route、mock response 或測試身分 bypass。邀請所需 Google identity 為本機合成 fixture，未登入外部 Google。

## 精確命令與 PASS 清單

```sh
sg docker -c 'LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu FONTCONFIG_FILE=/home/frank/.local/share/trip-record-pwlibs/fonts.conf node --experimental-strip-types --no-warnings scripts/ai-connect/unified-demo.mjs --layer p'
```

此單一命令包含 fresh lifecycle、資料建立、既有 01–08 安裝、App 啟動、11 組功能步驟、Playwright 截圖與結尾 teardown。p App 透過 `LOCAL_UNIFIED_DEMO=1` 明確載入僅限 p 的設定；broker 憑證只在 ignored p 目錄的 0600 檔案與程序記憶體中，teardown 一併刪除。未沿用 `.env.local`。

```text
PASS D free >= 50 GiB (67.29 GiB)
PASS fresh p: teardown then up
PASS AI Import disabled before production SQL 01..08
PASS production legacy bridge installed on p with synthetic owner; Import stays disabled
PASS install production SQL 01..08; real local Supabase Auth (owner/A/B/stranger)
PASS real p App on 3200; discovery and PostgREST ready
PASS 01 new DCR omitted scope -> one-click accessible/future/direct consent -> token
PASS 01 independent Claude DCR umbrella scope -> one-click consent -> token
PASS 02 pre-07 v4 grants: exact 9/4 operations, trips and 30-day cap; old omitted scope invalid_scope
PASS 03 direct create_trip: 2 flights + Booking.com lodging; 3 public summaries; pending; future trip visible
PASS 04 App RPC invite/join A; existing A connection sees joined trip without re-consent
PASS 05 HTTP + MCP: A claims flight, assigns B lodging, planner, booked; source terminal sync preserves assignee; activity actor/client/before/after
PASS 06 A undo succeeds; B later edit causes UNDO_CONFLICT; exact request replay; concurrent two connections yield one conflict
PASS 07 Import disabled: direct candidates, inactive draft, itinerary add/update; tier3 expense pending then App confirm
PASS 08 legacy zero participants: list/itinerary/shared/claim; stranger and limited spectator refused
PASS 09 existing bookings tidy: preview no writes -> one App confirm -> exact replay; no private data
PASS 10 propose grant writes pending; read_only grant writes refused
PASS UI Chromium actual p App: mobile 390x844 + desktop 1280x800; consent/connections/shared/legacy/tidy/tier3
PASS 11 revoke client 1 immediate read/refresh refusal; independent client 2 works
PASS 11 suspend A: current token immediately refused; refresh refused
PASS 11 refresh rotation: old-token reuse revokes entire grant and new access token
PASS AI Import remains disabled; D free >= 50 GiB (67.26 GiB)
PASS LOCAL_PERF_TEARDOWN_P_ONLY
```

原始 PASS 清單：[pass-list.txt](shots/unified/pass-list.txt)。

## 既有功能驗證（本輪重跑）

- `app_import.state.enabled=false` 在安裝前、安裝後、直接規劃操作與最後均有斷言。先安裝既有 production `legacy_bridge.sql`（合成 owner），再 01→02→03→04→05→06→07→08。本機 `perf-layer up` 基線原本未含 production legacy bridge；沒有修改 C 或正式版 bridge SQL。
- 兩個 v4 client／grant 於 07 前透過舊九參數 consent RPC 建立；遷移後交換 token，9／4 項 scope、指定旅程、propose 模式及 30 天到期維持原值。舊 client 的 omitted scope 在 preview 與 consent submission 都是 `invalid_scope`。實際讀取、四項 grant 的提案→App RPC 確認、九項 grant 的 refresh 也通過。
- 兩個新 client 分別以 omitted／umbrella scope 完成 DCR、PKCE、預設 consent 與 code exchange；每次新 consent 都斷言 accessible、無限期、指定 write mode 與 unified activity。建立及加入新旅程後，原連線立即看到旅程。
- 建立 2 航班＋1 Booking.com 公開飯店 URL；來源未確認用 `tentative` 表示，共享狀態維持 `pending`，URL 不推定已訂。A 認領航班、指派 B 住宿、設定 planner 與 booked；航廈同步保留 shared identity／assignee。共享摘要與 activity 皆以植入的 private sentinel／私密欄位斷言無洩漏。
- HTTP 與 MCP 都實際呼叫；A 的 undo 成功，B 後續編輯後拒絕 undo；相同 request ID 重試取得完全相同收據。兩個 OAuth connections 同時以相同 trip／item version 更新，精確一成功、一 `VERSION_CONFLICT`。
- 沿用前輪修正：unified collaboration undo 原本回傳 `MATES_CONFLICT`，現在回傳契約的 `UNDO_CONFLICT`；只轉換該 history CAS 錯誤，App mates RPC 原契約維持。新增回歸並更新既有斷言，07 manifest hash 已重新封存。
- 沿用前輪 Next config 修正：NextRequest 原本將 loopback IP 正規化成 localhost，導致真實 Next 路由的精確 issuer／Host 檢查拒絕。`skipProxyUrlNormalize` 保留輸入網址，issuer／Host 檢查規則維持。
- Legacy fixture 維持零 `trip_participants`，使用既有 frozen `legacy_trip_access` snapshot。行程、共享摘要、認領均經 HTTP；陌生人與 limited spectator 被拒絕。沒有以補 participant 解決舊旅程問題。
- Tidy fixture 模擬 08 前的歷史 source：只在 p 的 fixture transaction 暫停 source user triggers，寫入後立即恢復。實際 preview 不寫入、一次 App RPC confirm 產生兩摘要、原 request 完全冪等、再次 preview 為空，source 全列快照維持一致。
- 費用提案先證明零寫入；缺少付款／分帳確認被拒絕，補上 App 確認後只寫一次並可重試。另留一筆未確認費用供真實 ai-confirm 畫面驗收。
- 撤權證明前先正常 rotate／讀取，排除五分鐘 access token 自然到期造成假陽性；撤銷 client 1 後讀取及 refresh 都拒絕，client 2 仍可用。A 停用與 refresh reuse 的拒絕亦有實際 API 斷言。

## 本輪 UI 調整與瀏覽器驗證

- 完整共享卡只保留於「一起安排這趟旅程」。Day view 每筆為一列：圖示、航班號＋航線或飯店名稱、當地時間／住宿日期、狀態 chip、負責人；點選會捲動並聚焦原卡。實際斷言 Day 區域沒有 select 或完整卡片，且範例兩列不需要水平捲動。
- 負責人改為一列單一 select，含「未指派」及標記「（我）」的成員；狀態沿用 `ui-segment`，顯示待確認／已預訂／已取消。select、狀態按鈕與卡內操作最小高度 44px；網站連結亦使用既有按鈕樣式。
- 航班改為 `1/16 09:00 台北 → 12:00 首爾`，保留 IANA title／aria。不同出發／抵達日期會保留兩個日期，不將來源 wall-clock 轉為瀏覽器時區。住宿改用短日期範圍。
- 整理預覽每筆一行：`航班 ZZ303 TPE→ICN 1/16 09:00→12:00`、`住宿 合成歷史旅店 1/16–1/20`。保留私人票夾／憑證提醒與單一確認；斷言 dialog 無 raw ISO、IANA 可見文字或欄位格線。
- 手機新增行程按鈕移至日期列下方的獨立空間，保留原新增流程；實際幾何斷言不與「主要安排者」select 相交。
- Connections 隱藏空白指定／排除清單，保留非空清單；兩個 pre-07 固定到期 grant 均顯示「重新連線即可改為長期連線」，新長期連線不顯示此提示。
- 每個 viewport 都實際透過 App 選單將 ZZ202 指派給自己、確認，再從變更紀錄復原；狀態按鈕改為已預訂、確認，再復原為待確認；另驗證取消指派仍為未指派。這些是真實寫入／復原，因此手機 history 為 19 筆、桌面為 23 筆。共享資料狀態最後恢復原值。
- 每張 owner 圖及 friend 圖均檢查無頁面水平溢出；兩個 context 皆收集 browser pageerror，最終為 0。全部圖片只含合成帳號／資料，並斷言無 private sentinel、token 或 DB URL。

## 截圖與人工檢查

共 **26 張 PNG**，全部為最終同一次 fresh p demo，已逐張開啟檢視：每個 viewport 13 張（owner 12、friend A 1）。手機 **390×844**、桌面 **1280×800**，共享卡、負責人、TPE T2、狀態、Day 摘要列、主要安排者與 tidy 確認皆可讀。沒有載入中畫面、控制重複或新增按鈕遮擋。

一般全頁圖含完整捲動內容，PNG 高度可能超過 viewport。為避免 Chromium 將 fixed 底部導覽拼接在中段卡片上，僅在 fullPage screenshot 的 `style` 將 `.btm-tabs` 排到文件頁尾；App CSS 不受影響。所有 `focus` 與 tidy 圖均為精確 viewport，保留實際 fixed 導覽。旅程取證先等待今日足跡、成員名冊與頁面請求完成，避免擷取過渡畫面。

| 畫面 | 手機 viewport | 桌面 viewport |
| --- | --- | --- |
| Consent 收合 | [390×844](shots/unified/owner-consent-collapsed-390x844.png) | [1280×800](shots/unified/owner-consent-collapsed-1280x800.png) |
| Consent 進階＋禁用原因 | [390×844](shots/unified/owner-consent-advanced-disabled-390x844.png) | [1280×800](shots/unified/owner-consent-advanced-disabled-1280x800.png) |
| 連線設定（獨立 client／舊 grant／模式） | [390×844](shots/unified/owner-connections-390x844.png) | [1280×800](shots/unified/owner-connections-1280x800.png) |
| 共享航班／住宿全頁 | [390×844](shots/unified/owner-shared-flight-lodging-390x844.png) | [1280×800](shots/unified/owner-shared-flight-lodging-1280x800.png) |
| Planner＋航班分工近照 | [390×844](shots/unified/owner-shared-planner-flight-focus-390x844.png) | [1280×800](shots/unified/owner-shared-planner-flight-focus-1280x800.png) |
| 住宿負責人／預訂狀態近照 | [390×844](shots/unified/owner-shared-lodging-focus-390x844.png) | [1280×800](shots/unified/owner-shared-lodging-focus-1280x800.png) |
| 出發航班 TPE T2／可讀時間 | [390×844](shots/unified/owner-shared-departure-flight-focus-390x844.png) | [1280×800](shots/unified/owner-shared-departure-flight-focus-1280x800.png) |
| Day 共同行程摘要列 | [390×844](shots/unified/owner-day-shared-focus-390x844.png) | [1280×800](shots/unified/owner-day-shared-focus-1280x800.png) |
| Legacy 旅程全頁 | [390×844](shots/unified/owner-legacy-trip-390x844.png) | [1280×800](shots/unified/owner-legacy-trip-1280x800.png) |
| Legacy 負責人近照 | [390×844](shots/unified/owner-legacy-summary-focus-390x844.png) | [1280×800](shots/unified/owner-legacy-summary-focus-1280x800.png) |
| Tidy 公開摘要預覽 | [390×844](shots/unified/owner-tidy-preview-390x844.png) | [1280×800](shots/unified/owner-tidy-preview-1280x800.png) |
| Tier3 費用確認 | [390×844](shots/unified/owner-tier3-confirm-390x844.png) | [1280×800](shots/unified/owner-tier3-confirm-1280x800.png) |
| Friend A 登入共享旅程 | [390×844](shots/unified/friend-a-shared-390x844.png) | [1280×800](shots/unified/friend-a-shared-1280x800.png) |

## 本輪檢查與限制

| 命令 | 實際結果 |
| --- | --- |
| 上述 `unified-demo.mjs --layer p` | exit 0；23 PASS、0 FAIL；最終 teardown PASS |
| `npm run typecheck` | exit 0 |
| `npm test` | exit 0；115 passed、0 failed、0 skipped（預設 runner 的檔案層級計數） |
| `node --experimental-strip-types --no-warnings --test --test-isolation=none features/travel-mates/*.test.ts` | exit 0；24 passed、0 failed、0 skipped；含 3 個新增時間顯示案例 |
| `npx eslint features/travel-mates/MatesPanel.tsx features/travel-mates/presentation.ts features/travel-mates/presentation.test.ts features/travel-mates/MatesPanel.test.ts lib/ai-connect/ConnectionPage.tsx 'app/trip/[id]/page.tsx' scripts/ai-connect/unified-shots.mjs` | exit 0，無診斷 |
| `git diff --check` | exit 0 |
| `npm run build` | 未執行；本次使用隔離的 Next development App |

本輪共執行 4 次完整 fresh p demo：第 1、3、4 次 exit 0；第 2 次在旅程頁 navigation 等待 `load` 達 30 秒而 exit 1，仍完成 teardown。之後改為 DOM ready、60 秒導頁等待，並保留內容斷言。第 1 次人工檢查發現 fullPage fixed 導覽拼接；第 3 次發現 friend A 截圖仍在載入名冊／今日足跡，因此加入等待條件。上方全部 26 張圖與 PASS 清單只來自第 4 次最終 exit 0。初次未提權的 `sg` 呼叫另因 sandbox audit interface 拒絕啟動，未建立 demo；以核准的 sandbox escalation 執行上述完整命令後可正常運行。

本輪未重新執行前輪額外 PGlite DB／script suite 或 production manifest seal，因沒有改動相關功能或 SQL；真實 PostgreSQL 17 證據來自本次指定 p demo。未測外部 Google／真實 Sites／Claude 平台、部署或 production build；沒有待執行的 production 動作。
