# AI 確認權限修正

正式版的 proposal reader 直接呼叫 `auth.uid()`，但 Supabase 的 `postgres` 無法轉授 Auth schema 權限。改用既有的 `app_import.uid()`；它以 SECURITY DEFINER 讀取目前請求的 UID，不接受外部傳入身分。只給 reader `app_import` 的 USAGE 與該函式的 EXECUTE。保留 nologin、nobypassrls、RLS、撤銷檢查和 8 秒 timeout。

確認 API 只記錄固定階段碼：`AI_CONNECT_PROPOSAL_REQUEST_FAILED`、`AI_CONNECT_PROPOSAL_READ_FAILED`、`AI_CONNECT_PROPOSAL_AUTHORIZATION_FAILED`、`AI_CONNECT_PROPOSAL_CONFIRM_FAILED`、`AI_CONNECT_PROPOSAL_EXECUTE_FAILED`。不記錄底層錯誤、憑證或內容；對外仍回 403 `PROPOSAL_REFUSED`。

## 協調者驗證

只由協調者執行。先結束上次失敗、可丟棄的 p；不要操作 B、C 或 port 3000。每步成功才執行下一步；失敗就保留 p 核對。

```sh
cd /home/frank/projects/travel-record-project/my-trip-app-wt-4ab
node scripts/local/perf-layer.mjs --layer p teardown
node scripts/local/local-preflight.mjs --layer p --port 3200
node scripts/local/perf-layer.mjs --layer p up
node --experimental-strip-types scripts/ai-connect/launch-demo.mjs --layer p
node scripts/local/perf-layer.mjs --layer p teardown
node scripts/local/test-db-real.mjs ai-production
```

`launch-demo` 仍拒絕已有 AI schema 的 p。這次修改安裝用 SQL，已有 `production_v1` 的 p 不會自動更新，必須重建。預期通過 App 確認四站草案、MCP 讀回、撤銷後拒絕重播。

## 回復與驗證界線

若需回復 SQL，先停用 AI、備份 AI schemas，依序執行 `supabase/production/ai/03_ai_drafts.rollback.sql`、`02_ai_confirmations.rollback.sql`、`01_ai_connect.rollback.sql`。最後一份明確撤銷 wrapper EXECUTE 與 schema USAGE，再移除 reader。保留業務資料與匯入 ledger；連線和待確認提案會失效。

本次離線檢查：typecheck、修改檔案 ESLint 通過；DB／邊界／腳本測試 11 通過、1 個 PG17 專用測試略過；HTTP handler 測試 2 通過（首次受沙箱 loopback 限制，獲准重跑通過）。獨立 DB／授權審查無必要修正。未執行真 Supabase、PG17、部署或 production 存取。
