# Phase 2 Batch 2：K01 行前候選、投票與方案

原批次紀錄日期：2026-12-25。分支 `feat/korea-upgrade-phase-1`，基準 `5477586`；單一 Codex writer，依本批使用者指示實作，所有變更未提交。

R13 最新狀態：SQL／unit／scripts 已通過；定向 e2e 38 passed／3 failed／2 既有 skipped。3 個新增案例的合成群組資格已修正，重跑待使用者核准（原指示僅跑一次），詳見末節。

原批次狀態：**LOCALLY TESTED**；本機驗證結果見下表。真本機 Supabase／PostgREST／caller JWT 驗收 **PENDING Docker**，不宣稱 K01 已完成真服務驗收。

## 範圍與規格決策

- §3.1／B01：新旅程候選支援景點、餐廳、咖啡甜點、購物、住宿、娛樂、夜生活、交通、生活機能、緊急醫療、其他。每筆獨立 ID；不以名稱合併分店。保存地址、座標、地點識別碼、來源、零值估價與原意向。
- §3.1–3.2：可分享來源放候選欄位；私人備註與私人來源分表，以 trip qualification＋本人 member ID 限制讀取。私人欄位不複製到行程或快照。跨群組沒有共用私人候選投影。
- §3.2／B02：候選與清單為多對多唯一關聯。安排寫 `trip_itinerary.candidate_id`／`plan_id`，不刪候選；計數依所選方案，移除最後安排即顯示原意向。已安排預設收起，可勾選檢視。正式方案保留拖入時間格與拖回備選池；草稿以面板點按安排，避免在正式方案時間格誤改草稿。舊 relation-less activity 的退回方式保留，已有 candidate relation 則只刪安排。
- §3.3／B03：重用既有 `lib/domain/voting.ts` 的統計；意向沿用 `lib/domain/candidates.ts` 代碼。必去 +3、想去 +2、都可以 0、沒興趣 −1、不希望安排 −3；candidate/member PK 保證每人一份目前意見。中立計回覆、未投獨立顯示，列尚未回覆者；撤權／未綁定成員不算可投人數。旁觀者沒有讀寫票／私人候選權限。
- §6.5／C05／B08（方案範圍）：上限三份獨立方案，名稱自訂。第一份接收既有一般活動，其後新建為空方案；不隱性複製任何訂單。所選草稿的安排可獨立查看／新增／移除。
- 正式方案以 `trips.active_plan_id` 指向同一批獨立安排；套用只允許主辦人，鎖 trip row＋必填 version CAS，先保存前一正式方案完整行程快照，再切指標。A→B→A 不 INSERT／UPDATE 航班、住宿、帳務、票券或足跡。共用的 travel booking ID 不隨方案複製；固定票夾整合時間軸仍屬 Batch 3。
- 比較顯示已安排天數、項目數、以旅程基準幣別保存的候選估價合計；任一缺價即「未知」，零值仍為零。每人預估／步行／交通／必去覆蓋／自由活動缺資料顯示未知，不製造數字。
- 一般 itinerary SELECT 增加正式方案 restrictive RLS，舊 client／flag-off 也不混入草稿；草稿讀取透過獨立授權 RPC。正式規劃看板、詳情時間軸及首頁原有排程座標查詢使用正式方案過濾；主要交通批次修改也限定正式方案。這些座標仍是排程資料，沒有宣稱實際足跡。

## 實作與安全邊界

- `supabase/phase2/20261226000400_pretrip.sql` 為 additive layer C 草稿；包含候選欄位、私註、投票、清單、方案、安排關聯、正式快照、RPC、column ACL、permissive＋restrictive RLS 與 CAS／生命週期檢查。
- 新表僅授 authenticated SELECT；mutations 經受控 RPC，作者來自 session，不能以 JSON 指定他人選票或私人備註作者。候選／方案 FK 皆含 trip ID。
- M:390 類別 fence 只對 `legacy_eligible=false` 且實際 organizer／participant 的新旅程擴充；歷史旅程仍限 attraction，沒有開啟 legacy editing。沿用 hotfix operation lock、Phase 1 lifecycle fence。
- UI 沿用 `NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP`，僅新旅程掛新面板，使用現有 Modal／Card／Input／Button／CSS tokens。舊視覺與 BottomTabs 保留。
- ImportService／AI import actions 未修改，維持 MOCK；沒有新增可真寫的 import kinds 或撤批次能力。沒有執行 migration、遠端操作、部署或 Docker 權限變更。
- Layer manifests／policy fingerprints 離線重新產生；staging reset 只增加清除本批 schema，以供既有合成 C 重建測試。

## 變更檔案

| 範圍 | 檔案 |
|---|---|
| 規劃 UI／domain adapter | `app/trip/[id]/plan/page.tsx`；`features/plan/PretripPanel.tsx`、`pretrip.ts`、`pretripApi.ts`、`api.ts`；`features/plan/hooks/usePlanData.ts`、`usePlanMutations.ts` |
| 正式行程／型別 | `features/itinerary/api.ts`、`hooks/useItinerary.ts`；`features/trips/api.ts`、`hooks/useTrip.ts`；`lib/types.ts` |
| SQL／生成清單 | `supabase/phase2/20261226000400_pretrip.sql`、`.rollback.sql`；`supabase/staging/upgrade.json`、`legacy_baseline.json`、`hotfix_baseline.json`、`provenance.json`、`reset.sql`；`scripts/local/policies-c.json` |
| 測試與工具 | `features/plan/pretrip.test.ts`、`mutations.test.ts`；`features/journal/r11.test.ts`；`tests/db/pretrip.test.mjs`；`tests/e2e/pretrip.spec.ts`、`mock.ts`、`phase1-rpc.ts`；`scripts/dev/e2e-servers.mjs`；`scripts/staging/generate-layers.mjs`、`staging.test.ts` |
| 文件 | 本報告、`docs/phases/PROGRESS.md`、`docs/KNOWN_ISSUES.md` |

## 原批次驗收與實際命令

只使用合成資料、example.test 與虛構成員。測試過程不載入真實環境檔、不使用正式 API。

| 命令 | Exit／結果 | 證據邊界 |
|---|---|---|
| `npm run typecheck` | 0；無型別錯誤 | 靜態型別 |
| `npx eslint .` | 0；0 errors／5 既有 warnings | 全 repo，既有圖片 warnings 另列 |
| `npm test` | 0；709 passed／0 failed／0 skipped | 包含投票統計／安排計數／零價與未知 |
| `npm run test:db` | 0；152 passed／0 failed／0 skipped | PGlite，非真 Auth／PostgREST |
| `npm run test:scripts` | 0；150 passed／0 failed／0 skipped | 合成 staging／local scripts |
| `LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npm run test:e2e && npm run test:e2e:clean` | 0；244 passed／4 既有 skipped／0 failed；cleanup 0 | Mock backend；手機／桌面 emulation |
| `TRIP_E2E_PROJECTS=desktop-chromium,phase1-management LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npx playwright test tests/e2e/pretrip.spec.ts tests/e2e/plan.spec.ts --repeat-each=2` | 0；30 passed／4 既有 skipped／0 failed | 34 cases；新 K01 手機觸控／桌面拖曳各連跑兩次，原有三 viewport 規劃回歸各兩次 |
| `npm run test:e2e:clean`（定向後） | 0 | 僅清本 checkout 測試 artifacts／隔離 snapshots |
| `git diff --check` | 0 | 無空白診斷 |

新增 PGlite 測試涵蓋 11 類、同名分店、三清單移除一份、私人欄位隔離、五級唯一票與撤回、旁觀／外人／匿名拒絕、候選重排、方案獨立、CAS 舊版本衝突、強制失敗回復 pointer＋snapshot、來回套用不複製訂單、生命週期／撤權、保留資料 rollback。

既有測試保留所有斷言；僅更新新依賴的測試替身與新增 migration 的精確 manifest 數量／順序。初次 unit 的新依賴未注入、scripts 的舊 manifest 長度、DB reset 殘留 schema 與 DnD ref 的 lint 診斷均已依失敗修正，不跳過測試。

完整 e2e 僅執行一次（248 cases，15.3 分鐘）。本批兩條 390／1365 視窗流程均通過；原有四個平台情境 skip 未更動。最終拖曳／刷新變更另執行定向連跑兩次：34 cases，30 passed、4 既有 mobile mouse-drag skipped，0 failed（2.8 分鐘），cleanup exit 0；新 K01 的四次執行皆通過。沒有新增 skip 或 expected failure。完整 e2e 產生的兩張非本批 screenshot 已還原至原追蹤版本，不包含在功能 diff。

## 風險、未執行與交接

- 真本機 Supabase integration 尚待 owner 授予 Docker socket 存取；不得 sudo／改 group／socket／daemon。此批無真服務驗收。
- PGlite 證明交易失敗回復與舊版本 CAS；不代表真正多連線 deadlock／競爭排程已實測。直接舊 editor 與方案交易同時寫時可能回衝突，需重新整理再試。
- 跨人分組、時間重疊提示、固定訂單衝突／時間軸引用、實際 visits 屬後續批次；此批 B08 僅方案估價不重算未選方案的範圍。
- 通用歷史／任意 snapshot 復原、真 AI 匯入 ledger 與候選撤批次未開放；切回既有方案沿用該方案當前安排，保存的正式快照為唯讀證據。

## Rollback

先關閉既有旗標並停止本批 UI 寫入。SQL rollback 撤銷 `app_pretrip_write` authenticated EXECUTE，恢復 attraction 類別 fence，保留方案／快照／私註／關聯與正式過濾函式，避免草稿混入正式資料或丟失隱私欄位。這是保留資料的安全鎖定，不是完整刪除 schema。任何正式套用／rollback 仍需另行授權；本批只在合成 PGlite 驗證。

## 原批次 Completion Report

候選／多清單、五級投票、獨立方案、正式指標 CAS 與快照及既有規劃頁整合為 **LOCALLY TESTED**。完整 e2e 的 K01 390／1365 流程通過，最終手機觸控／桌面拖曳版本各連跑兩次也通過。所有指定命令 exit 0；既有平台 skip 與圖片 warnings 保留，測試沒有刪除或改弱。

真本機 Supabase／PostgREST／caller JWT 與真兩帳號持久性仍 pending Docker，整體 K01 integration 未完成。已同步 Progress／Known issues；本報告記錄本批規格決策，不額外擴大到 Batch 3／4。沒有 commit／push／merge／tag／deploy，沒有正式服務連線或 migration 套用。


## R13 修正紀錄（2026-12-25；基準 dbb82c2）

本次以 R13 獨立審查的三項發現為範圍，單一 writer，先新增回歸測試再修正。以下結果是本次重新執行的證據；上方原批次數字保留為歷史，不代表本次重跑完整 e2e。

| R13 發現 | 修正及規格依據 | 回歸證據 |
|---|---|---|
| P1：已發布的 A 在切換正式方案 B 後仍由 SECURITY DEFINER 分享 RPC 外流 | §1.2、§2.1、§6.5／C05：Phase 1 分享 RPC 額外限制 `plan_id IS NULL OR plan_id = active_plan_id`。透過 JSON 欄位取值兼容 Phase 2 尚未新增欄位的安裝順序；欄位存在後同樣嚴格過濾。Phase 2 rollback 不覆寫此函式。 | 發布 A、B，套用 B；既有及後加入旁觀者皆只見 B 與無方案共用活動；rollback 後仍不混入草稿。 |
| P1：flag-off／舊 client 先插行程再刪候選，使選票、私註、清單關聯 cascade 遺失 | §3.2–3.3／B02–B03、§6.5：新旅程直接 candidate DELETE 由 SECURITY INVOKER trigger 拒絕（42501），不依賴 UI 旗標；legacy 保留原行為。flag-off 的新旅程使用同一 version CAS 非破壞 `place` RPC；省略方案時鎖定並使用當前正式方案，尚無方案則在同一交易建立「正式方案」及接收既有活動。保留共用 note；私人備註仍不複製。 | 先插後刪的同交易及分開請求皆拒絕刪候選，分開請求可補償刪除新活動；多清單、多人選票、私註、原 ID／意向保留。放置及退回保留全部附屬資料，首次放置失敗回復方案及指標；stale CAS 拒絕。unit 驗證 RPC 路由、拒絕傳遞、不執行 candidate DELETE。新增 flag-off 瀏覽器拖曳／reload 案例。 |
| P2：草稿 RPC 讀取 ticket 完整內容 | §1.2 私人票券、§2.1／A07：`app_pretrip_items` 限定 `item_type='activity'`，票券繼續走持有人授權介面。 | 合成 activity／ticket 共存，主辦人及同行者的草稿 RPC 皆只回傳 activity，直接查詢無授權 ticket 也不可見。 |

RED 證據：修正前 `node --experimental-strip-types --test features/plan/mutations.test.ts` 為 7 passed／1 failed；`node --test tests/db/pretrip.test.mjs` 為 8 passed／5 failed，重現分享、ticket、cascade、缺少省略方案的安排入口及 rollback 分享隔離。原有測試及斷言保留；測試沒有新增 skip。新增 rollback 斷言曾使用旁觀者直接查表作期望值，已改為由測試管理角色取得正式且已發布項目，避免把本就受限的旁觀查表結果誤作分享投影。

本次變更：`supabase/phase1/20261226000100_phase1_membership.sql`、`supabase/phase2/20261226000400_pretrip.sql`／`.rollback.sql`、`features/plan/api.ts`、`features/plan/hooks/usePlanMutations.ts`、`app/trip/[id]/plan/page.tsx`、`features/plan/mutations.test.ts`、`tests/db/pretrip.test.mjs`、`tests/e2e/plan.spec.ts`／`phase1-rpc.ts`、本文件與重新生成的 layer manifests。policy fingerprints 亦離線重算，本次未改 policies，內容不變。

### 本次檢查

所有測試依序執行；e2e 沒有與 typecheck、ESLint、DB 或 scripts 並行。啟動前指定 `ps` 檢查為 0 個其他 Playwright run；D: 約 75 GiB 可用，記憶體 available 約 10 GiB。

| 命令 | 實際結果 |
|---|---|
| `node scripts/staging/generate-layers.mjs .` | exit 0；重新生成四份 manifests，sourceHead 為 dbb82c2，sourceDirty=true |
| `node scripts/local/generate-policies.mjs` | exit 0；B／C fingerprints 重算，內容不變 |
| `npm run typecheck` | 初次 exit 2，Trip 可為 null 的 hook 型別已修正；修正後及最終 fixture 修改後皆 exit 0 |
| `npx eslint .` | exit 0；0 errors／5 個既有圖片 warnings |
| `npm test` | exit 0；714 passed／0 failed／0 skipped |
| `npm run test:db` | exit 0；163 passed／0 failed／0 skipped；PGlite |
| `npm run test:scripts` | exit 0；150 passed／0 failed／0 skipped |
| `TRIP_E2E_PROJECTS=desktop-chromium,mobile-pixel,mobile-iphone,phase1-management LD_LIBRARY_PATH=/home/frank/.local/share/trip-record-pwlibs/root/usr/lib/x86_64-linux-gnu npx playwright test tests/e2e/plan.spec.ts tests/e2e/plan-locate.spec.ts tests/e2e/pretrip.spec.ts tests/e2e/phase1-management.spec.ts` | exit 1；43 cases，38 passed／3 failed／2 既有 skipped，3.3 分鐘；單一 worker、僅兩個隔離 servers |
| `npm run test:e2e:clean` | exit 0；e2e 失敗使原 `&&` cleanup 未執行，故另行執行清理；成功移除 artifacts／隔離快照 |
| `npx eslint tests/e2e/plan.spec.ts` | 最終 fixture 修正後 exit 0；0 errors／0 warnings |
| `git diff --check` | exit 0 |

3 個 e2e 失敗都在新增 R13 測試進入規劃頁之前：fixture 使用 Alpha 成員，卻把新旅程掛在 Beta 群組，flag-off 的既有 group access gate 因此正確拒絕。已把此合成旅程改掛 Alpha，不變更產品授權、不移除或放寬任何斷言。既有 plan／plan-locate／phase1-management／pretrip 案例皆通過；新增測試的拖曳／reload 尚未完成實測。已提出僅重跑這 3 個案例的核准問題；未取得同意前遵守「e2e 只跑一次」，不再次執行。不能宣稱 R13 瀏覽器回歸已通過。

原批次既有的兩個 mobile mouse-drag skips 未修改；本次未新增 skip。phase1-management 產生的非本次截圖已還原至 HEAD，未保留於 diff。

### 風險與 rollback

新旅程直接刪候選會明確拒絕，包含舊版 client 的刪除按鈕；非破壞候選刪除／回收桶不在這次範圍。舊 client 若以分開請求先插入行程，刪候選時會失敗，候選及附屬資料仍保留；既有 client 會補償刪除剛新增的行程。新 client 全部使用交易 RPC，沒有這個中間狀態。未知旅程版本／過期版本交由 RPC 拒絕，不退回破壞性流程。

Phase 2 rollback 保留 candidate delete guard、activity-only 草稿讀取、正式方案 RLS 與分享 RPC 的正式方案條件，只撤銷新寫入入口；flag-off 放置在 rollback 後會安全失敗。未連線正式 Supabase／R2／Google／Vercel，未讀取真實環境檔或私人資料，未執行 migration／部署／commit／push／merge／tag。

Docker socket 權限仍由 owner 處理；未使用 sudo、未改群組／socket／daemon。`test:db` 僅為 PGlite，真 Supabase／PostgREST／caller JWT／多連線競爭驗證未執行；Playwright 使用隔離快照及合成 mock，不能替代真服務驗收。
