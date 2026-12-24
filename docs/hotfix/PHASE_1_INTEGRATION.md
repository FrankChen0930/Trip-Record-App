# Hotfix → Phase 1 integration review

2026-12-25；目標 `feat/korea-upgrade-phase-1`；合併來源 `hotfix/1.0-security`。
`hotfix-1.0-rc1^{}` 與來源 branch 均為 `0c4ffa98f0fc83004676d8806048a586a1ca5734`。
使用 `git merge --no-ff --no-commit hotfix/1.0-security`；保留 staged/uncommitted，未 commit/push。

## 衝突與逐檔決策

| 檔案 | 決策 |
|---|---|
| `app/members/page.tsx` | 採 hotfix session 成員資格、移除 PIN 與 localStorage 身分切換；保留 Phase 1 lint 清理。 |
| `app/page.tsx` | 採 hotfix 群組必填、延後封面上傳與錯誤提示；保留 Phase 1 首頁入口及 lint 修正。 |
| `app/trip/[id]/expense/page.tsx` | 保留 Phase 1 derived 表單預設、error/retry；整合 hotfix session 與名冊錯誤／loading。 |
| `app/trip/[id]/memo/page.tsx` | 保留 Phase 1 error/retry/loading；使用 hotfix 安全名冊與維護辨識。 |
| `components/QueryError.tsx` | 統一為一個元件，支援既有 named/default imports、選填 error/onRetry；同時保留 maintenance 辨識與重試。 |
| `docs/dev/ENVIRONMENTS.md` | 保留 Phase 1 文件及歷史結果；hotfix 專屬文件完整保留於 docs/hotfix/。 |
| `docs/ops/BACKUP_AND_RECOVERY.md` | 保留 Phase 1 文件及歷史結果；hotfix 專屬文件完整保留於 docs/hotfix/。 |
| `docs/testing/BASELINE_RESULTS.md` | 保留 Phase 1 文件及歷史結果；hotfix 專屬文件完整保留於 docs/hotfix/。 |
| `docs/testing/TESTING_GUIDE.md` | 保留 Phase 1 文件及歷史結果；hotfix 專屬文件完整保留於 docs/hotfix/。 |
| `features/members/hooks/useTripMembers.ts` | 採 hotfix rosterState、session 名冊；保留 Phase 1 refetch，以支援 memo/expense 重試。 |
| `features/members/hooks/useVisibleMembers.ts` | 採 hotfix session 可見名冊與 rosterState 錯誤傳遞。 |
| `features/memo/hooks/useMemoMembers.ts` | 保留 Phase 1 useTripMembers alias；實際使用整合後的安全名冊。 |
| `package.json` | 採 Phase 1 scripts（含 verify:isolation）；兩邊 dependencies/lock 相同，未 npm install。 |
| `scripts/backup/common.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/db-dump.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/decrypt.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/encrypt.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/helpers.test.ts` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/manifest.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/objects.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/preflight.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/r2-client.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/r2-download.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/r2-inventory.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/restore-drill.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/storage-backup.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/backup/verify.mjs` | 保留 Phase 1 較新的備份／還原工具與合成測試。 |
| `scripts/db/local-command.mjs` | 採 Phase 1 isolated workspace 的本機 DB 執行器。 |
| `scripts/dev/clean-test-artifacts.mjs` | 採 Phase 1 checkout-hash 限定清理與 live-process lock；移除舊版全域 trip-record-e2e-* sweep，避免刪除另一 worktree 的運作中 snapshot。 |
| `scripts/dev/start-e2e-server.mjs` | 保留 Phase 1 runIsolated 與共用 workspace；加入 hotfix devIndicators:false，避免測試工具遮住主題按鈕。 |
| `scripts/dev/with-isolated-env.mjs` | 採 Phase 1 env-free workspace 與 runIsolated。 |
| `scripts/setup/local-setup.sh` | 採 Phase 1 隔離 Docker 檢查。 |
| `tests/e2e/detail.spec.ts` | 採 Phase 1 KI-N1 正常斷言、CSV/XLS/XLSX 與主題測試；搭配 hotfix session fixture。 |
| `tests/e2e/identity.spec.ts` | 採 hotfix signed-out、unbound、PIN retired 與 session 不可被 localStorage 切換測試。 |
| `tests/e2e/isolation.spec.ts` | 採 hotfix 正常 passing 斷言；移除 P0-1 expected-failure，保留 URL 拒絕、匿名 401 與 bearer 跨群組空結果。 |
| `tests/e2e/memo-expenses.spec.ts` | 保留 Phase 1 error/retry、置中捲動與全部 payload 斷言；桌面正常 click，手機整合 hotfix 原生 touch（檢查 hit-test、visualViewport 與畫面範圍）；整合 hotfix shared member 歷史結算與安全名冊測試。group_members 失敗改在更早的權限閘門驗證拒絕、未渲染內容與重試恢復。 |
| `tests/e2e/mock.ts` | 採 hotfix session、bearer、RLS 模型、Storage 與 RPC mocks；只允許同源 Next HMR WebSocket。 |
| `tests/e2e/photos.spec.ts` | 整合 hotfix shared-member 歷史相簿與 Phase 1 P2-4 正常非重疊斷言。 |
| `tests/e2e/plan.spec.ts` | 採 Phase 1 三來源 error/retry 與既有 DnD 測試，使用 hotfix session mock。 |

## 其他整合

- 保留所有 hotfix SQL 與安全回歸測試，未對雲端或正式環境執行。
- Phase 1 共用隔離已通過實際 build，移除 `scripts/dev/isolated-build.mjs`；其既有測試轉接 `prepareWorkspace`／`installOfflineHarness`，保留 dotenv、generated artifacts 排除、offline hooks 與清理檢查，package 保持原本 build script。
- `app/trip/[id]/plan/page.tsx` 的 Phase 1 QueryError 傳入原始 error，使 hotfix 維護辨識可用。
- `docs/README.md`、`docs/phases/PROGRESS.md` 增加 hotfix pointer；測試指南更新 session 模型與 P0-1 正常斷言。

## 驗證

| 指令 | Exit | 結果 |
|---|---:|---|
| `npm run typecheck` | 0 | 無診斷 |
| `npx eslint .` | 0 | 0 errors／6 no-img-element warnings |
| `npm test` | 0 | 449 pass／0 fail／0 skip |
| `npm run test:db` | 0 | 28 pass／0 fail／0 skip；PGlite 合成 fixture |
| `npm run test:scripts` | 0 | 56 pass／0 fail／0 skip；包含轉接後的 build 隔離測試 |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e && npm run test:e2e:clean` | 0 | 126 cases：122 pass／0 fail／0 expected-failure／4 skip；zero retries；6.9m。後接 clean exit 0，產物與本 checkout E2E workspace 已移除 |
| `node scripts/dev/with-isolated-env.mjs -- npm run build` | 0 | Next 16.5.3 webpack compile、TypeScript、prerender 通過；Phase 1 隔離足以取代 hotfix build workaround |
| `npm run verify:isolation` | 0 | real Next dev runtime 排除 env／parent canaries 且 hot reload 通過 |
| `npm audit --omit=dev` | 0 | found 0 vulnerabilities |

前兩次 E2E 在修正後中止並重新完整執行：第一次 exit 130，39 pass／3 fail／1 interrupted／2 skip／81 未跑，問題為 Next dev indicator 遮擋、memo 錯誤先被 route gate 攔下、支出名冊錯誤文字。第二次 exit 130，49 pass／1 fail／1 interrupted／2 skip／73 未跑，找出 hotfix 的 `sidebar-hamburger` class 隱藏手機首頁入口；已保留 Phase 1 的 `home-menu`。沒有新增 expected-failure、放寬 click、停用斷言或增加 retries。

第三輪完整跑完：exit 1，121 pass／1 fail／4 skip；Pixel 支出編輯重現既有 KI-N7（visualViewport 座標偏移），已整合 hotfix 的原生 touch／hit-test／範圍檢查與 Phase 1 置中捲動；本輪稍後 iPhone 同案例已用新操作通過；之後固定版本完整最終 run 為 122 pass／0 fail／4 skip（exit 0），Pixel／iPhone 支出編輯均通過。

中止後一次重啟因 stale child PID lock 拒絕啟動（exit 1、未執行測試）；已從外層確認沒有 Next／test server，再移除本次明確 workspace 的 stale lock。未改動 lock guard。

全部資料均為合成資料；未使用真實 env／production／cloud，未 commit/push。

## 交接邊界與限制

- 39 個衝突已逐一解決；保留本機 merge 的 staged/uncommitted 狀態，由協調者 review／commit。
- 原始未追蹤 user files 不納入 index；未修改它們，未 commit／push／部署。
- 證據限合成 fixture、PGlite 與 Chromium（含 Pixel／iPhone 模擬），沒有實際 OAuth、正式 RLS／Realtime／Storage／R2 或真機驗收。
- 4 skips 為桌面不適用的手機首頁／照片幾何案例各 1，及兩個手機不適用的滑鼠 DnD 案例；未新增 skip。
- 原有六個 no-img-element lint warnings 保留；沒有 lint errors。KI-N7 的觸控操作在本輪通過，不把單輪結果延伸為真機穩定性保證。
