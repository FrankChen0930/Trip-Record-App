# p API、ChatGPT 與計時補測交付

分支 `wt/p4a1-sql`，起點 `f35edb1`；API／ChatGPT 提交 `ac20295`。變更及協調者命令見 [AI_CHATGPT.md](AI_CHATGPT.md)，計時限制與未來修正見 [BROWSER_DIAGNOSTIC.md](BROWSER_DIAGNOSTIC.md#後續修正click_to_visible-的取樣解析度)。每筆本機提交均附指定 Co-Authored-By。未 push、merge、rebase，未修改 SQL、套件、環境及其他 worktree。

## 本次實跑

- `npm run typecheck`：exit 0，0 型別錯誤。這是原 App 範圍，不包含 tests/local。
- `npx eslint scripts/local/verify-api.mjs scripts/local/verify.test.mjs playwright.local.config.ts tests/local/ai-chatgpt.spec.ts tests/local/perf-measurement.ts tests/local/p-perf.spec.ts scripts/import/browser-perf.test.ts`：exit 0，0 errors／0 warnings。
- `npx tsc --noEmit --target es2022 --module esnext --moduleResolution bundler --esModuleInterop --skipLibCheck --allowImportingTsExtensions --allowJs --resolveJsonModule tests/local/ai-chatgpt.spec.ts tests/local/p-perf.spec.ts scripts/import/browser-perf.test.ts`：exit 0，0 型別錯誤，另外覆蓋本次 local 測試、計時 helper 及腳本測試。
- `npm run test:scripts`：受限沙箱首次 exit 1，186 pass／19 fail／0 skipped，包含 spawnSync EPERM 及子行程空輸出。自動核准放寬沙箱後，原命令重跑 exit 0，**205 pass／0 fail／0 skipped**。未更動失敗測試或降低斷言。原始 log：`/tmp/p4a1-test-scripts.log`、`/tmp/p4a1-test-scripts-unrestricted.log`（暫存檔，不提交）。
- `flock -w 45 /tmp/trip-e2e.lock env LOCAL_LAYER=p LOCAL_SUITE=ai-chatgpt LOCAL_APP_URL=http://127.0.0.1:3200 LOCAL_SHOTS=test-results/p4a1/ai-chatgpt npx playwright test --config=playwright.local.config.ts --list`：exit 0，**2 tests in 1 file**。只列案，沒有瀏覽器或服務連線。
- `flock -w 45 /tmp/trip-e2e.lock env LOCAL_LAYER=c LOCAL_SUITE=ai-chatgpt LOCAL_APP_URL=http://127.0.0.1:3100 LOCAL_SHOTS=test-results/p4a1/ai-chatgpt npx playwright test --config=playwright.local.config.ts --list`：exit 0，同為 **2 tests in 1 file**。兩次列案前均設定使用者指定的 LD_LIBRARY_PATH、FONTCONFIG_FILE。
- `git diff --check`：exit 0。

## 未驗證及協調者待跑

沒有跑 build、完整 App 單元、mock browser、真 PostgreSQL API 或 local browser，沒有重跑效能。新 suite 的畫面、寫入、防重、清理及 8 PNG 是待驗證項目，不把 --list 計為測試通過。

協調者待跑：`node --experimental-strip-types scripts/local/verify-api.mjs --layer p`，及 **LOCAL_SUITE=ai-chatgpt**（p 的完整共享鎖命令見 AI_CHATGPT.md）。不需要重跑 `p-perf`；未來量測自動採用新頁面 frame 時間戳，目前報告仍應以協調者已有的 server_action_http 為精確 HTTP 數字。

使用者先前提供的 reapplied 結果（correct-real 5/5、verify-import 2/2、verify-concurrency 8/8、import 1、ai-candidates 3）是協調者既有證據，未在本次重跑，也不轉記為新 suite 結果。p 第 16 項 API 仍待實跑確認；目前只修好快照路徑並通過離線測試。
