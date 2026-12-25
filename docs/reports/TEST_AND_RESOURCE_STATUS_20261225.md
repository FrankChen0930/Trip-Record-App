# 測試與資源狀態

日期：2026-12-25。以下為 FACTS3 的 coordinator 重跑／確認最終結果；本文件工作者未重跑產品命令、build、e2e 或 audit。沒有 npm registry 或任何網路存取。IMPLEMENTED / LOCALLY TESTED 不等於真服務 INTEGRATION TESTED 或產品 PRODUCTION VERIFIED；兩者均尚未完成。

## 兩樹最終結果與基準

| 命令／範圍 | integration 前基準 `779ad84` | integration `fb1af82`＋未提交最終 | hotfix rc7 前基準 | hotfix `0925902`＋未提交 RC8 |
|---|---|---|---|---|
| `npm run typecheck` | 已接受基準 | exit 0 | 不新增推測 | exit 0（tsconfig.check.json） |
| ESLint | 不新增推測 | 0 errors／5 warnings | 歷史 28 errors（scope 不同） | 30 errors／6 warnings，均既有，無新增；同範圍 c3c6686 為 33 errors |
| `npm test` | 627 pass | 696 pass | 234 pass | 247 pass |
| `npm run test:db` | 81 pass | 108 pass | 46 pass | 54 pass |
| `npm run test:scripts` | 112 pass | 141 pass | 18 pass | 18 pass |
| `npm run verify:isolation` | 不新增推測 | exit 0 | N/A | N/A：hotfix 無 Phase 0 tool |
| 完整 `npm run test:e2e` | 186 passed／4 skipped | 235 passed／4 skipped／0 failed；11.5 分鐘，一次完整執行 | 133 passed＋4 expected-fail＋4 skipped | 182 passed／4 skipped／0 failed；7.7 分鐘，coordinator 執行 |
| RC8/R11 specs `--repeat-each=3` | N/A | 不另算整樹 pass | N/A | 162 passed（H14），與完整套件分開 |
| isolated `npm run build` | 舊報告留歷史 | exit 0，`scripts/dev/with-isolated-env.mjs -- npm run build`，coordinator | 先前 pass 聲明乾淨重現失敗 | exit 0，排除環境檔、dummy env，coordinator |
| `npx tsc --noEmit -p tsconfig.json` | 不新增推測 | 不新增推測 | TS18048 可重現 | exit 0（修正後） |
| `npm audit --omit=dev` | 不新增推測 | 0 vulnerabilities，coordinator | 不新增推測 | 0 vulnerabilities，coordinator |

Unit 增量為 integration 69、hotfix 13；DB 增量 27／8；scripts 增量 29／0。e2e pass 從 186→235、133→182，但 rc7 expected-fail 的轉換與新增案例不能簡化成全部新增測試。4 個 skips 為既有裝置適用限制；沒有為求綠刪除、跳過或放寬測試。integration 仍有既有圖片 warnings、手機 touch drag 驗證缺口。

Build finding：Next build 讀 `tsconfig.json` 含 tests/e2e，而一般 typecheck 用 tsconfig.check。`tests/e2e/mock.ts:37` TS18048 在 pristine rc7 也會失敗，故不能再寫 rc7 clean isolated build 通過；test-only optional chaining 修正後，完整 tsc 與 hotfix isolated build 均 exit 0。建議發布前保留兩種檢查。此文件任務按要求未執行 build／e2e。

## 證據層級及歷史失敗

| 層級 | 實際覆蓋 | 不能推論 |
|---|---|---|
| Node unit／scripts，LOCALLY TESTED | 純函式、服務、合成 repository、validators／guards、41 條文件 CLI 範例 | 真 credentials 有效、雲端連通或正式資料正確 |
| PGlite DB，LOCALLY TESTED | 記憶體 PostgreSQL、合成 auth/storage、RLS／SQL draft／分層 rollback/reapply | 真 Supabase Auth/PostgREST／Storage／Realtime、PostgreSQL 多 session 並行 |
| Playwright，LOCALLY TESTED | 真本機瀏覽器＋mock backend；session/drafts／mobile layout／import 等 | 真 Google OAuth／R2 CORS／signed media／Vercel 或實體手機 |
| isolated build／isolation，LOCALLY TESTED | 合成 env、排除真環境檔的型別與編譯／隔離 | production env、部署成功、真服務互通 |
| Owner 唯讀 facts，PRODUCTION VERIFIED（Owner 回報） | metadata／preflight／policy inventory、離線真備份 reconcile aggregates | 本文件 worker 曾連線、功能已上線或真畫面顯示成功 |
| 真服務 INTEGRATION TESTED／產品 PRODUCTION VERIFIED | 尚無完成宣稱 | staging 16 項與真手機仍 BLOCKED／NOT TESTED |

先前 worker 的 scripts／browser 曾因 sandbox `spawnSync`／loopback `listen EPERM` 失敗或 0 cases；H12／PORT 等是中途快照，最終結果由 coordinator 的 FACTS3 覆蓋，不能把那些中途失敗當現在仍未補跑。H14 專用 session-task clock 修正測試競態，同時修了真 iPhone layout 遮擋，原斷言與正常點擊保留。

## 資源與 cleanup

coordinator 最終快照：**D: 76 GB free、RAM 約 10 GB available、本輪無 OOM**。D: 小於 50 GB 即停止大量寫入；本輪遵守。晨間報告曾記錄其他輪 OOM，不等於本輪再次 OOM。facts 記錄本輪最多 2 writers＋唯讀 reviewers、一次一份 e2e；本文件任務在 integration 單一 writer，不開子工作者／背景 job。

LOCALLY TESTED：integration `npm run test:e2e:clean` exit 0（PORT2），H14 hotfix targeted run `npm run test:e2e:clean` exit 0；只證明各 cleaner allowlist 範圍已清，不宣稱所有 worktrees／tmp／備份全清。最終 hotfix full run 的獨立 cleanup 結果未在 FACTS3 另列，不能補造。私人原始輸出、備份、PersonalOS 清單保留 owner 私有位置；不讀取／刪除。離站副本與明文 staging cleanup 是否已完成仍由 Owner 核對，先 dry-run、先驗還原，不刪原件。

文件任務驗證只做 Markdown 內部連結／內容檢查、hotfix 副本 byte equality 與指定文件 diff whitespace；不觸碰原有程式／測試或使用者未追蹤工具檔。所有程式測試數字為上述已驗證轉錄，不計入本次重跑。
