# Phase 2 Batch 2：K01 行前候選、投票與方案

日期：2026-12-25。分支 `feat/korea-upgrade-phase-1`，基準 `5477586`；單一 Codex writer，依本批使用者指示實作，所有變更未提交。

狀態：**LOCALLY TESTED**；本機驗證結果見下表。真本機 Supabase／PostgREST／caller JWT 驗收 **PENDING Docker**，不宣稱 K01 已完成真服務驗收。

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

## 驗收與實際命令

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

## Completion Report

候選／多清單、五級投票、獨立方案、正式指標 CAS 與快照及既有規劃頁整合為 **LOCALLY TESTED**。完整 e2e 的 K01 390／1365 流程通過，最終手機觸控／桌面拖曳版本各連跑兩次也通過。所有指定命令 exit 0；既有平台 skip 與圖片 warnings 保留，測試沒有刪除或改弱。

真本機 Supabase／PostgREST／caller JWT 與真兩帳號持久性仍 pending Docker，整體 K01 integration 未完成。已同步 Progress／Known issues；本報告記錄本批規格決策，不額外擴大到 Batch 3／4。沒有 commit／push／merge／tag／deploy，沒有正式服務連線或 migration 套用。
