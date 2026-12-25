# Batch 1：合法同行者入口與資料範圍

日期：2026-12-25。基準 `feat/korea-upgrade-phase-1 @ 1a5e6be`，全部變更未提交。
本批為 LOCAL DRAFT／LOCALLY TESTED；未執行遠端 SQL、部署或真實服務驗證。

## 變更與規格決策

| 範圍 | 決策與規格依據 | 狀態／證據 |
|---|---|---|
| RC8 同步 | `supabase/hotfix/` 20 檔逐一以 `git show hotfix-1.0-rc8:<path>` 複製並比對 bytes；來源 tag `881e1cb`。移植兩個 DB 測試及兩份 runbook 的 Realtime 修正 | LOCALLY TESTED；rc8-security／realtime-publication，含 publication absent、Dashboard 已移除及 rollback 順序 |
| 首頁／路由 | §1.1、§1.2、A05：開 F1 後首頁合併 caller-scoped summaries 與可讀 raw rows；不再以目前群組過濾同行者。layout 先查 trip role，主辦／同行進原頁，旁觀在所有一般子路由只掛分享投影，無資格拒絕。settings 保留既有 organizer-only gate | LOCALLY TESTED（unit／PGlite）；mock browser 待執行 |
| 同行名單 | §1.1、A04：F1 使用 `app_list_trip_participants`，包括 unbound，與群組名冊分開。未綁定者可供文字帳務既有分攤流程選取，沒有自動推定歷史固定 ID | LOCALLY TESTED（PGlite）；不把未綁定者當登入角色 |
| Server guard | §2.1、A07：F1 使用 caller JWT 的 `app_trip_role`；只允許 organizer／participant，無 Owner/admin 旁路。F1 關閉保留 hotfix group API matrix | LOCALLY TESTED（unit），未連 R2／Supabase |
| lifecycle | §2.3、A10：新增 planning／ongoing／completed／archived、nullable `manual_lifecycle` override、正整數 version；UPDATE 由 trigger 加版本，基本資料／交通設定／公開範圍以預期版本 CAS 更新。共同 lifecycle helper、restrictive policies 與 trigger 同時限制直接寫入及 definer RPC；未知 facts 狀態仍拒絕寫入 | LOCALLY TESTED（unit／PGlite）；這是本批指定的最小四態子集，不宣稱完整五態 A10 已完成 |
| 支出作者／新旅程寫入 | §1.2「修改本人支出」、A04：只有新 authenticated INSERT 由 DB 填 `created_by`，不由 payer 推測作者。同行可記帳，只改／刪自己所記錄的支出；主辦人同樣不能修改別人支出。父旅程、作者及 ID 不可移換。server resource adapter 只由 created_by 判定作者，歷史 NULL 作者保持拒絕。completed／archived 鎖帳 | LOCALLY TESTED（PGlite）；歷史作者留 NULL、payer／participants 文字原樣保留，歷史資料無自動認領 |
| Column grants | A07：為新增 metadata／作者給最低權限；Q 補 trips.base_currency SELECT／INSERT／UPDATE column grants | LOCALLY TESTED（新旅程以 KRW 建立與寫帳）；沒有給 authenticated lifecycle 轉換權 |
| Travel 隱私 | §1.2、B10／B11／B13：lodging、transport 原始訂單表僅同行可讀，旁觀沒有投影；flight 原始列只給搭乘者，passenger links 只回本人，且只能由航班建立者指派，防止非搭乘者自行加入取得資料。主辦人／建立者不因此取得航班內容或別人的訂位私密欄位 | LOCALLY TESTED（PGlite 直接 SELECT／回傳欄位），不能用隱藏 UI 代替資料層拒絕 |
| Flight 建立相容 | B10：新航班尚無 passenger link 時不能 SELECT；用 client UUID 做已檢查的 INSERT，接既有成員關聯步驟後重新查詢，避免放寬 creator SELECT。新航班連結失敗重試先補 links | 尚未交易化；交易與完整成員替換仍屬 Batch 3 |

F1＝`NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP=1`；未開時首頁、layout、名冊與 server hotfix guard 保持舊行為。

## R12 前的歷史驗證

下表保留前一輪結果；本次修正後的有效結果見文末 R12 驗證。

所有資料均為 synthetic，email 僅 `example.test`，PGlite 為記憶體資料庫。

| 命令 | 本次結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx eslint .` | exit 0；0 errors／5 個既有 `no-img-element` warnings |
| `npm test` | exit 0；703 tests，703 pass，0 fail／skip |
| `npm run test:db` | exit 0；133 tests，133 pass，0 fail／skip；本批新增 13 項累積 layer C 案例 |
| `npm run test:scripts` | exit 0；150 tests，150 pass，0 fail／skip |
| `node scripts/staging/generate-layers.mjs .` | exit 0，PASS LAYERS；重新產生 A/B/C digests 及 hotfix snapshots |
| `node scripts/staging/generate-health.mjs` | exit 0，PASS HEALTH |
| `node scripts/local/generate-policies.mjs` | exit 0，PASS LOCAL_B_POLICIES／PASS LOCAL_C_POLICIES；包含 local media fence |
| `git diff --check` | exit 0 |
| 指定 mock e2e subsets | PENDING：前置 `pgrep -f "node_modules/.bin/playwright"` 匹配 PID 1（Codex）；尚未啟動 Playwright，等待允許排除祖先程序 |

待前置檢查方式確認後的預定 browser 命令（目前未執行）：

```sh
TRIP_E2E_PROJECTS=phase1-management,travel-mobile,desktop-chromium npx playwright test \
  phase1-management.spec.ts travel.spec.ts trips.spec.ts identity.spec.ts detail.spec.ts \
  memo-expenses.spec.ts rc8-regressions.spec.ts \
  --project=phase1-management --project=travel-mobile --project=desktop-chromium
```

新增 PGlite 案例先驗證 organizer、same-group／cross-group／one-off participant 成功，再驗證 spectator、後加入 spectator、outsider、未同行 Owner、anon；另驗證 foreign author／父旅程偽造、歷史文字不變、封存拒絕、撤權後 stale passenger link 不生效，以及 additive rollback／reapply。

第一次完整檢查發現並修正：local fingerprint 缺 local media fence、travel rollback helper 的相依順序、staging chain 增加一個 phase1 draft 的預期順序。移植 runbook 時保留本分支 §8.2 的有效 reconcile CLI（`--backup-root`／snapshot time），因 tag 原版範例使用本分支工具已拒絕的 `--config`。未削弱或刪除測試；舊 observer-flight 預期改為零列，符合更窄隱私要求。

## 檔案

- 入口與名冊：`app/page.tsx`、`app/trip/[id]/layout.tsx`、`features/trips/hooks/useTrips.ts`、`features/home/tripVisibility.ts`、`features/home/components/TripActions.tsx`、`features/members/hooks/useTripMembers.ts`、`lib/types.ts`。
- Server／狀態：`lib/server/hotfix.ts`、`lib/server/repository.ts`、`lib/authz/types.ts`、`lib/authz/lifecycle.ts`。
- Travel：`features/travel/api.ts`、`features/travel/TravelForm.tsx`。
- SQL：`supabase/phase1/20261226001000_trip_lifecycle{,.rollback}.sql`、`supabase/phase2/20261226000200_multi_currency{,.rollback}.sql`、`supabase/phase2/20261226000300_travel_bookings{,.rollback}.sql`，以及 tag 同步的 6 個 hotfix SQL。
- 產物：`supabase/staging/{legacy_baseline,hotfix_baseline,upgrade,provenance}.json`、4 個 `supabase/staging/snapshots/hotfix/` Realtime snapshots、`scripts/local/policies-c.json`；B 指紋與 health 重生後和原版一致。
- 工具：`scripts/local/generate-policies.mjs`。
- 測試：`features/home/tripVisibility.phase1.test.ts`、`lib/server/hotfix.phase1.test.ts`、`tests/db/batch1-companion-access.test.mjs`、`tests/db/{rc8-security,realtime-publication,travel-bookings}.test.mjs`、`scripts/staging/staging.test.ts`、`tests/e2e/{mock,phase1-rpc}.ts`、`tests/e2e/{phase1-management,trips}.spec.ts`。
- 文件：本檔、`docs/hotfix/HOTFIX_1_0_RUNBOOK.md`、`docs/hotfix/HOTFIX_RC8_READINESS.md`。

## 邊界、風險與 rollback

- 真 local Supabase／PostgREST＋caller JWT＋兩帳號持久驗證：**PENDING Docker socket owner access**。未用 sudo、更動群組／socket／daemon或嘗試連正式服務。PGlite 不代表 Supabase integration PASS。
- 分享頁只用現有 allowlist：摘要、published itinerary／places 座標、album metadata。封面與照片簽名仍未接通，顯示既有封面 fallback 與相簿數量／待整合說明。沒有把媒體 Storage lockdown 解除，也未提供完整相簿圖片或互動地圖驗收。
- 本批 lifecycle 不提供手動完成／封存／重開 UI／RPC、日期與 endpoint timezone 自動計算、reopen audit；這些仍待 Batch 4。R12 已補齊現有內容表的寫入約束。四態持久值不會被 server 自行改成日期推導值。
- 新 trip expense 的 INSERT／UPDATE／DELETE 已移除 legacy flags 依賴；既有 Phase 1 legacy snapshot 相容讀取政策不在此批重寫，不能藉本批推定歷史同行／作者歸屬。
- Travel 主表與 member links 仍非單一交易；改選／移除成員、付款事件與 TodayCard 首頁接線屬 Batch 3。只儲存主表成功不能當整組 booking 成功。
- Local rollback：先回退 travel/Q（若要撤回其全部表與欄位須另行保存新資料）；lifecycle rollback 關閉所有支出 INSERT／UPDATE／DELETE（包括 legacy），保留作者不可變 trigger、lifecycle fence、CAS／稽核與最小 facts；**保留 lifecycle／version／created_by 欄位及資料**，可再套 forward draft。沒有設計自動丟棄新帳目。
- `supabase/hotfix/` rollback 完全依 rc8 原檔保留；不因本批開啟 Realtime、MCP、maintenance 或 production media。
- 不宣稱 K01–K03 完成。不 commit／push／merge／tag；未觸碰未追蹤的使用者設定檔。


## R12：findings → fixes → tests

本節覆蓋前述歷史 pending 記錄。仍為 LOCAL DRAFT，沒有操作正式服務或套用遠端 SQL。

| Finding | 修正與規格依據 | 回歸證據 |
|---|---|---|
| High：照片物件先刪、資料列後拒絕 | §1.2、§2.1：新增 nullable `trip_photos.created_by`，只在新 authenticated INSERT 設作者，歷史作者不推測；未知作者拒絕。UPDATE 保護作者、父旅程與物件身分。作者／主辦權限及 lifecycle 由 DB DELETE 最終確認，主辦刪除他人照片在同交易寫 `photo.organizer_deleted` audit。只有 DELETE RETURNING 確認一列成功後才呼叫 R2；全域 shared-reference 檢查保留 | `deletePhoto.test.ts`：DB error／zero rows 不呼叫物件刪除；PGlite 接實際 `deletePhoto`：非作者、未知作者、封存作者／主辦皆為 0 個 R2 callback；另驗證 organizer audit |
| High：封存仍可寫共用內容 | §2.3、A10：`app_trip_content_writable` 作為共同 lifecycle 判斷，core／finance restrictive policies 與跨 19 個內容表的 lifecycle trigger 防止直接寫入及 SECURITY DEFINER RPC 繞過；travel 原有資格政策仍保留。完成後只在 lifecycle 層允許照片／日記 INSERT，日記仍受既有未核實作者之 fail-closed 政策限制；照片實測可新增。封存全內容拒絕，分享範圍縮小、取消公開及私人授權縮減仍可行 | completed／archived 逐表 INSERT／UPDATE／DELETE 矩陣（新建另一旅程不受既有封存旅程影響）；含 FX／預算、travel links／private details、legacy private tables。直接呼叫 publication RPC 拒絕新增公開，visibility/private grants 撤權仍通過 |
| High：rollback 重開他人 legacy 支出 | §1.2、§2.1：rollback 全面關閉支出寫入，保留作者不可變 trigger 與全部安全下限，forward 可重套 | legacy flags=true；本人／他人／NULL 作者 × planning／completed／archived UPDATE／DELETE 均拒絕；另測實際修改作者被 trigger 拒絕、資料與歷史文字不變、reapply |
| Medium：trip version 未形成 CAS | §2.3、§3.2 多人編輯衝突原則：旅程基本資料、封面第二次儲存及主要交通設定帶編輯快照版本。server visibility RPC 以 version 條件更新，舊二參數入口拒絕無版本請求。未開 F1 時保留舊 schema 相容分支。衝突顯示「旅程已被其他人更新，請重新整理後再試。」 | `updateTrip.test.ts` 同版本兩次更新只有第一次成功；PGlite visibility RPC stale version=40001；新增管理頁 browser conflict 案例驗證繁中訊息及新版公開範圍未遭覆寫 |
| Low：旁觀者 facts 多回傳狀態內部欄位 | §1.2、A05：旁觀者只回必要授權摘要 `id/groupId/visibility/organizerMemberId/participants`；organizer ID 固定 null、participants 空陣列；不回 lifecycle、manual、version 或日期內部 facts | 有限公開／群組分享精確比較 Object.keys 及值；同行者仍可取得必要版本與 lifecycle |
| e2e：空封面導致 Unsplash 外連 | 沿用現有頁面封面區與主題；支出頁改用本機 `public/default-trip-cover.svg`。首頁既有 token 漸層 fallback 保留，不靠測試攔截掩蓋外連 | 原 cross_group／one_off companions 案例完整保留 `mock.blocked === []`；新增 conflict 案例同樣驗證無外連 |

另補 Phase 1 單獨安裝的回歸：共同 trigger 不得提早解析尚未安裝的 Phase 2 `travel_ref_trip`；先以失敗案例證明，再改為依表名延後解析，獨立 Phase 1 與累積 layer 都通過。另先補一般 planning 旅程關聯刪除的失敗斷言，再修正 parent DELETE 後 FK cascade 的判斷；只承認已通過父列授權／lifecycle 的巢狀 cascade，照片仍要求已知作者，主辦刪他人照片仍有 audit。此合成 fixture 先移除既有非 cascade 的 participant FK 參照，不修改 FK；未知作者照片仍會使整筆刪除交易拒絕並保留父／子列。

### 刪除失敗語意與安全邊界

DB 與 R2 無法在同一交易提交。本次選擇 DB 授權刪除優先；R2 清理失敗時資料列已刪除、可能留下原圖／縮圖孤兒物件，沒有自動重試或背景清理。原本「R2 失敗必留 row 以供重試」的測試已改為驗證新契約：DB 已成功刪除且物件仍保留；原有 error／zero-row、共享引用及所有授權斷言保留並增加未共享物件拒絕案例。這是避免未授權破壞的順序修正，不能宣稱跨服務原子性或回收桶／30 天保留已完成（§6.5）。

Storage 仍維持既有 lockdown；沒有新增服務角色 bypass、沒有移轉歷史媒體作者。媒體 presign 在旅程資格後、R2 簽名前再次檢查 lifecycle；未知／拒絕／RPC error 均不進入物件工作。真實 PostgREST/JWT/R2 整合仍因 Docker socket 尚未由 owner 授權而未執行；未用 sudo、未更動群組、socket 或 daemon。

### R12 變更檔案

- 媒體：`app/api/photos/{object,presign}/route.ts`、`features/photos/lib/deletePhoto{,.test}.ts`、`lib/server/mediaWrite{,.test}.ts`、`lib/serverRoutes.test.ts`。
- CAS／UI：`features/trips/{api,updateTrip,updateTrip.test}.ts`、`features/trips/hooks/useTripMutations.ts`、`features/plan/{api,mutations.test}.ts`、`features/plan/hooks/usePlanMutations.ts`、`features/management/api.ts`、`features/management/TripSettings.tsx`、`features/memberships/api.ts`、`features/invitations/errors.ts`、`lib/types.ts`、`app/page.tsx`、`app/trip/[id]/plan/page.tsx`。
- 本機封面：`app/trip/[id]/expense/page.tsx`、`public/default-trip-cover.svg`。
- SQL／產物：`supabase/phase1/20261226001000_trip_lifecycle{,.rollback}.sql`、`supabase/phase2/20261226000200_multi_currency.sql`、`supabase/phase2/20261226000300_travel_bookings.sql`、`supabase/staging/upgrade.json`、`scripts/local/policies-c.json`。
- 測試／文件：`tests/db/batch1-companion-access.test.mjs`、`tests/e2e/{mock,phase1-rpc}.ts`、`tests/e2e/phase1-management.spec.ts`、本文件。既有 Batch 1 未提交內容及使用者未追蹤設定均保留。

### R12 驗證

| 命令 | 結果 |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx eslint .` | exit 0；0 errors，5 個既有 no-img-element warnings |
| `npm test` | exit 0；706/706 pass，0 fail/skip |
| `npm run test:db` | exit 0；143/143 pass，0 fail/skip |
| `npm run test:scripts` | exit 0；150/150 pass，0 fail/skip |
| `node scripts/staging/generate-layers.mjs .` | exit 0；PASS LAYERS |
| `node scripts/local/generate-policies.mjs` | exit 0；PASS LOCAL_B_POLICIES／PASS LOCAL_C_POLICIES |
| `node scripts/staging/generate-health.mjs` | exit 0；PASS HEALTH |
| 完整 e2e（指定 LD_LIBRARY_PATH） | exit 0；全套僅 1 次，246 項＝242 pass、0 fail、4 個既有平台條件 skip；12.4 分鐘。cross_group／one_off 與新增 CAS UI 案例皆通過，無需重跑失敗 spec |
| `npm run test:e2e:clean` | exit 0；Removed Playwright artifacts and E2E server snapshots |
| `git diff --check` | exit 0 |

迭代檢查記錄：最初 typecheck 有 3 個 Supabase projection 型別推導錯誤（exit 2），修正回傳型別後 exit 0。第一輪完整 `npm test` 為 706 項、689 pass／17 fail（新增 helper 未接到既有動態載入 harness、舊合成照片缺已知作者、transport harness 無 getQueryData）；修正 harness 並由 UI 傳快照版本後，完整重跑 706/706 pass。第一輪完整 DB 為 140 項、139 pass／1 fail（新增合成物件 key 不符合既有 trip prefix guard）；修正合成 key 後為 142/142 pass，再加入 Phase 1 獨立安裝回歸並修正 optional helper 提早解析，最終 143/143 pass。這些失敗均未以跳過／降低原安全斷言處理；`npm run test:scripts` 各輪均為 150/150 pass。

e2e 的 4 個 skip 沿用原有條件：桌面不執行手機首頁導覽／BottomTabs 幾何案例；兩個手機專案不執行桌面滑鼠拖曳基線。對應案例仍在適用平台執行，本次沒有新增 skip 或削弱 blocked-request 斷言。所有 R12 新增案例均通過。

所有測試只使用 synthetic data（`example.test`）；e2e 使用既有隔離副本與離線 harness，不載入 checkout 真實 dotenv。D: 可用 76 GiB（本輪開始 browser 前量測，超過 50 GiB 下限）。未執行 build、部署、正式 DB 操作或真服務整合；未 commit/push/merge/tag。
