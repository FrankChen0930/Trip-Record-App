# 真 p 驗收腳本啟動修正

本輪只修正 `scripts/ai-connect/real-demo.mjs` 的名稱遮蔽。`main` 內的 `let process` 使前面的 `process.argv` 落入 TDZ；子程序控制物件、重啟、HTTP／SDK 呼叫與 finally 清理統一改用 `handler`，`stop` 參數也改名。Node 全域 `process` 繼續處理 argv、PATH 與 exitCode。

新增 `real-demo.test.mjs`，用已安裝的 ESLint 解析整個 `scripts/ai-connect/*.mjs`，以 `no-shadow`、`builtinGlobals: true` 及明確的 Node `process` 全域檢查名稱遮蔽。不匯入或執行真 p driver，不需要 p、env、網路或新套件。修正前測試抓到第 27／54 行兩處遮蔽；修正後 1 pass、0 fail。其餘同目錄檔案沒有相同遮蔽。

## 本輪檢查

- `npm run typecheck`：exit 0，無診斷。
- `npx --no-install eslint scripts/ai-connect/real-demo.mjs scripts/ai-connect/real-demo.test.mjs`：exit 0，無診斷。
- `node --experimental-strip-types --test --test-isolation=none scripts/ai-connect/real-demo.test.mjs`：exit 0，1 pass、0 fail。
- `npm test`：exit 0，Node 24.19.0 reporter 列 96 個測試檔通過、0 fail；不沿用前輪 819 個內部案例的數字。log：`/tmp/p4c1-tdz-unit.log`。
- `npm run test:scripts`：未完成，超過兩分鐘沒有新輸出後中止，exit 130。中止前記錄 181 個通過、23 個失敗，沒有完整套件結算。新增遮蔽測試通過；既有 HTTP／MCP、子程序、Playwright 設定等測試失敗。log：`/tmp/p4c1-tdz-scripts.log`。
- 單獨重跑既有 handler HTTP 測試：exit 1，`listen EPERM: operation not permitted 127.0.0.1`，確認 sandbox 擋 loopback。其他 scripts 失敗原因尚未逐項確認，不全部歸因於 EPERM。log：`/tmp/p4c1-tdz-loopback.log`。
- `env -u DB_TEST_URL npm run test:db`：exit 0，PGlite 282 pass、0 fail／skipped／cancelled。log：`/tmp/p4c1-tdz-db.log`。
- `git diff --check`：exit 0。

## 協調者依序重跑

這次失敗發生在讀取 p 設定與 fixture 操作前。依協調者回報，已建立的全新 p 已 seed，ai-connect apply／status 通過且仍保留；直接沿用這一個 disposable p，不重建、不重套 migration。每一步成功才繼續：

```bash
cd /home/frank/projects/travel-record-project/my-trip-app-wt-fin
set -euo pipefail
test "$(git branch --show-current)" = wt/p4c1-read
test -z "$(git status --porcelain)"
git log -1 --format='%H %s'
npm run test:scripts
node scripts/ai-connect/sql.mjs --layer p status
NODE_NO_WARNINGS=1 node --experimental-strip-types scripts/ai-connect/real-demo.mjs --layer p
```

保留受測 SHA、退出碼及去識別 log。這輪要求 p 留著，以上沒有 rollback 或 teardown。沒有執行 Docker、Supabase CLI、真 p、3000、B/C、build 或外部服務；沒有變更 SQL、RLS、env、既有斷言或 timeout。真 p 修正後結果與完整 scripts 回歸仍待協調者驗證。
