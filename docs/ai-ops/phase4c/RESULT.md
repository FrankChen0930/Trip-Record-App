# Phase 4C 本輪結果

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

本次整合結果以 INTEGRATED_EVIDENCE.md 為準。以下是來源分支 `wt/p4c0，程式 539d6dc` 的歷史紀錄；其中未執行、空間讀值、logs 路徑與測試總數只適用來源版本，不是目前整合狀態。來源工作樹不提供本輪操作命令。

## 來源分支證據


受測程式 `539d6dc`，分支 wt/p4c0。五項唯讀已接到同一核心；HTTP 與官方 SDK MCP 在同一個 mock repository 實跑，兩端看得到相同合成 tripId、短碼與即時改名。Day 2、候選、票數、Day 3 預置雨天草案相同，正式行程不變；單一連線撤銷不影響另一端，重新綁定後移除旅程資格，兩端明細都拒絕。服務只聽 127.0.0.1，正常／拋錯路徑有 finally 清理；demo 已驗結束後原埠可重新綁定。

這是「測試授權」，不是 App 登入、OAuth 或外部供應商連線。真 App MCP 仍固定拒絕 MCP_GRANT_REQUIRED，沒有新增 App route、MCP 註冊、服務角色代替 caller 或任何寫入工具。未修改既有 SQL、RLS、權限函式、角色、grants、env、寫入操作、import re-auth/version/undo 保護。

## 本輪精確檢查

| 命令／檢查 | 結果 | 證據 |
| --- | --- | --- |
| `npm run typecheck` | exit 0，無診斷 | logs/typecheck.log |
| `npx --no-install tsc --noEmit -p scripts/ai-ops/tsconfig.json` | exit 0，無診斷 | logs/ai-ops-tsc.log |
| `npx --no-install tsc --noEmit -p scripts/ai-gateway/tsconfig.json` | exit 0，無診斷 | logs/gateway-tsc.log |
| 變更 TS/MJS 的 ESLint（精確檔案命令在 COORDINATOR_COMMANDS.md） | exit 0，0 errors、0 warnings | logs/eslint.log、gateway-eslint.log |
| `npm test` | exit 0，813 pass、0 fail、0 skipped、0 cancelled | logs/unit.log |
| `npm run test:scripts` | 最後一輪 exit 0，271 pass、0 fail、0 skipped、0 cancelled | logs/scripts.log |
| `npm run test:db` | exit 0，PGlite 266 pass、0 fail、0 skipped、0 cancelled | logs/db.log |
| `node --experimental-strip-types scripts/ai-gateway/demo.mjs --source mock` | exit 0，兩端比較／改名／草案／撤權／埠釋放均通過 | logs/demo-mock.log |
| 手動 server：啟動 3210 → health → SIGINT → 再綁 3210 | exit 0，PASS MANUAL_START_HEALTH_SIGINT_PORT_FREED | 本輪終端實跑，logs/manual-check.md 記摘要 |
| `node --check scripts/ai-gateway/source-p.mjs` | exit 0，只驗語法，沒有執行真 p | 本輪終端實跑 |
| `git diff --check` | exit 0 | 本輪終端實跑 |
| 對基底比對 authorization／supabase／app／import／authz | 無差異 | `git diff --quiet 69606a5 -- lib/server/authorization.ts supabase app lib/import lib/authz` |

Node 的 MODULE_TYPELESS_PACKAGE_JSON 提示仍會出現，未改專案 module 型別壓掉提示。沒有延長 DB authenticated 8 秒限制、刪測試或降低斷言。既有 exact availableOperations 斷言只新增第五項；PGlite 模擬 PostgREST builder 只新增 neq，以驗 active 排除。

新增負測試涵蓋未綁定 token、預設無 scope、個別撤銷／重新綁定、到期、撤旅程資格、帳號切換、跨旅程、summary-only、寫入拒絕、未知操作／欄位、Origin 邊界、production／Vercel 拒絕啟動，以及 HTTP 和 MCP 讀取中撤銷後不回資料。保留真 App MCP 拒絕測試。草案 unit／PGlite 驗分頁、帳號 cursor、active 變動、實體刪除、RLS 及回傳白名單；原 Day 0、固定交通住宿、timezone null、失效票回歸全部仍通過。

## 套件與邊界

只新增 devDependency `@modelcontextprotocol/sdk@1.32.2`。先依指定命令離線安裝，因 ENOTCACHED 失敗；再依明示授權使用 npm registry，僅取得 SDK 和其依賴，cache 放 /tmp/p4c-npm-cache，未執行 install scripts/audit。lockfile 包含 SDK 依賴樹；fast-deep-equal、side-channel、side-channel-list 也是該依賴樹用到的既有 transitive 版本更新。沒有其他新增直接套件，也未連外部 App、模型或部署端點。

測試授權只在 scripts/ai-gateway，兩個 token 不輸出或持久保存。p adapter 的 fixture SQL 只供協調者、受原 perfTarget guards 限制；真正讀取走合成使用者的驗證 session、固定 user/member 及 caller RLS，不走管理憑證。fixture 名稱、草案日與參與資格的控制不經 gateway。

## 未驗證與後續

新 gateway 的真 p／真 Supabase Auth／PG17 端到端未執行，只有語法和離線合約證據；不要借用 Phase 4B 真 p 舊通過。協調者依 COORDINATOR_COMMANDS.md 新建可丟棄 p、套 reviewed A 再套 query B、seed 一次、跑 --source p，最後還原 A、核對並精確 teardown。本 worker 未起 p，沒有真 p 可清理。

4B.2 是另一 worker 的工作，未整合、未驗收，草案明確標為預置。真 OAuth、持久 grant、HTTPS 部署、ChatGPT／Sites、Claude、帳號配對、外部資料保存／區域、正式 build、瀏覽器／Playwright、日常 C 升級及備份還原均未驗證。供應商細節「需外部確認」。沒有 push／merge／rebase、tags、GitHub／Vercel／Supabase 或 Sites 設定變更。

本輪所有 mock listener 已停，demo 與手動流程均證明埠釋放；沒有碰 3000、B/C 或別人的工作樹。Windows D 一次讀值與責任在 ONLINE_TEST_INVENTORY.md。交付目錄 `/home/frank/trip-record-handoffs/phase4c-local/run-20261228-0400/`，先讀 START_HERE.md。
