# Phase 1 continued implementation 交接

狀態：**IMPLEMENTED / LOCALLY TESTED**（本機合成 unit／PGlite；新增 UI 沒有瀏覽器驗收）。2026-12-25，worktree `my-trip-app-wt-b2`，基底 `fb1af82`。未提交／推送／合併。沒有讀取真實環境檔／憑證、安裝套件、連外、build 或 e2e；未動 Import worker 擁有的路徑及使用者未追蹤檔案。正式 Data API 關閉與 hotfix-first 基線不變。

## 決策與交付

- **IMPLEMENTED / LOCALLY TESTED**：server request context、caller JWT Repository port／Supabase adapter／合成 Memory fake、逐次重新載入 facts 的 authorization service、資源歸屬查核、錯誤與驗證 helpers。隱藏／不存在旅程同回 404。§1.1、§1.2、§2.1、A02/A05/A06/A07。
- **IMPLEMENTED / LOCALLY TESTED**：原照片路由的 requireTrip 委派新相容層，既有 route、安全矩陣與 apiGuard 測試保持原樣；Places 無私有目標，維持 bound-member guard。嚴格 Phase1 和 hotfix 相容決策分開，沒有擴大 API_SECURITY_MATRIX 行為。
- **IMPLEMENTED / LOCALLY TESTED（DRAFT SQL）**：005 既有 active bound 可見成員普通入群，拒跨組管理／自改／邀請式提權，idempotent、audit；不提升角色。§1.1、§1.3、A06。
- **IMPLEMENTED / LOCALLY TESTED（DRAFT SQL／UI 未做瀏覽器驗收）**：006 受 SQL 過濾的最小歷史待整理清單、受控指派與 Owner compare-and-set 復原。依 R10，NULL-group trip 與 owner-less favorite 均無可信來源群組，只能由 Owner 列出及指派並留 audit；群組管理員不得憑目的群組或已知 ID 認領。NULL-group trip 指派後保持 private，沒有推測同行、主辦或歷史帳務。目前 draft 沒有核實的來源群組欄位，因此不提供推論式群組管理員整理路徑。§0.1、§1.2、§7.2、A11。
- **IMPLEMENTED / LOCALLY TESTED（DRAFT SQL／UI stub）**：007 人類 Owner 維護 session，15 分鐘預設／30 分鐘上限、單 trip 唯讀摘要、重新驗證、audit、end/timeout；不改一般 RLS／MCP。一般 client 無 EXECUTE，UI 僅準備狀態提示；trusted human channel 未接通，不能宣稱可用維護功能。§2.2、A08。
- **IMPLEMENTED / LOCALLY TESTED（DRAFT metadata）**：008 Owner 用量資料列 RPC，server 共用計算函式支援 trip/group/uploader、共用物件去重、external URL 排除、70/85/95 警告；沒有 enforcement。無 size／thumbnail／recycle／uploader 可信欄位時顯示未知與筆數。UI 門檻只本頁預覽，未持久化。§2.2、A09。
- **IMPLEMENTED / LOCALLY TESTED（DRAFT SQL）**：009 最小 caller-scoped authorization facts，支援旁觀者而不放寬 raw trips RLS，不洩漏其他人的 organizer ID；無權／不存在同回 null。§1.2、§2.1。
- **IMPLEMENTED / LOCALLY TESTED**：新增 15 個 authz/server named unit cases 與 8 個 PGlite cases；覆蓋跨組／跨趟、one-off 群組隔離、removed/pending/unbound/suspended、organizer/member/admin/Owner、自改角色、邀請濫用、資源歸屬、維護與 rollback/reapply/unlock。

詳細契約與部署前限制見 [SERVER_DATA_LAYER](SERVER_DATA_LAYER.md)。管理頁保持 membership feature flag、繁中、components/ui、CSS tokens、三主題、BottomTabs 與 session boundary。

## 最終檢查（逐一執行）

| 指令 | 精確結果 |
|---|---|
| `npm run typecheck` | exit 0，0 diagnostics |
| `npx --offline eslint lib/server lib/authz/hotfix.ts lib/authz/management.ts lib/authz/management.test.ts lib/authz/policy.ts lib/serverAuth.ts features/management/Management.tsx features/management/Operations.tsx features/management/api.ts features/management/ui.tsx tests/db/phase1-operations.test.mjs` | exit 0，0 errors／0 warnings |
| `npm test` | exit 0；runner 報告 60 tests（檔案層級）、60 pass、0 fail／skip／cancel |
| `npm run test:db` | exit 0；89 tests、89 pass、0 fail／skip／cancel |
| `npm run test:scripts` | 原沙箱 exit 1：112 tests、103 pass／9 fail；含 spawnSync／loopback listen EPERM。較寬鬆本機權限以完全相同指令重跑 exit 0：112 tests、112 pass、0 fail／skip／cancel |
| `git diff --check` | exit 0 |

保留的首輪診斷：完整 unit 首輪 59/60，既有 session 測試 loader 不接受新 Operations import；改以原 UI 入口提供面板，未改測試。該 session 檔單獨 23/23，之後完整 60/60。新增 MemoryRepository 初測發現共享 fixture alias，已於建構與讀取複製資料，後續全套通過。首次 ESLint 3 個 unused warnings 已修正，最終為零。沒有刪除、跳過或放寬任何既有測試。

scripts suite 僅執行既有合成測試；其中 Playwright config／snapshot 檢查不等於執行瀏覽器 e2e 或 build。PGlite 單 backend 不等於 PostgreSQL 多 session 並行證據。

## 待辦與不可宣稱的能力

1. Production 逐欄 schema/ACL、真 JWT、Supabase RLS 與多人 PostgreSQL 鎖／交易仍待隔離核對；新增 SQL 全部有指定 DRAFT header，從未套 production。
2. 缺可信 lifecycle 欄位時 SupabaseRepository 一般寫入 fail closed；缺 uploader／expense author／document grants 時資源操作拒絕。不能把合成 Memory facts 當 production 授權。hotfix 路由依原行為運作，未冒充完整 Phase1 media policy。
3. MCP grant/OAuth adapter、Owner 人類通道／重新驗證、真正維護 banner 與 end 控制仍待接通；目前 UI 明示尚未啟用。SQL session 逾時即失效，逾時 audit 在下次存取補記，沒有主動排程。
4. size／thumbnail／recycle／uploader metadata、可信 provider 用量、門檻設定持久化未接通。只有統計／警告，沒有配額 enforcement。
5. 新增 UI 瀏覽器、手機／三主題、真 Auth 及正式服務驗收由協調者另行安排。本次沒有執行 build／e2e，沒有任何正式整合驗收宣稱。

## 檔案清單

- `docs/phases/phase-1/CONTINUED_IMPLEMENTATION.md`
- `docs/phases/phase-1/MANAGEMENT_UI.md`
- `docs/phases/phase-1/PHASE_1_INTERIM_REPORT.md`
- `docs/phases/phase-1/SERVER_DATA_LAYER.md`
- `features/management/Management.tsx`
- `features/management/Operations.tsx`
- `features/management/api.ts`
- `features/management/ui.tsx`
- `lib/authz/hotfix.ts`
- `lib/authz/management.test.ts`
- `lib/authz/management.ts`
- `lib/authz/policy.ts`
- `lib/server/authorization.test.ts`
- `lib/server/authorization.ts`
- `lib/server/context.ts`
- `lib/server/errors.ts`
- `lib/server/hotfix.ts`
- `lib/server/index.ts`
- `lib/server/repository.ts`
- `lib/server/usage.test.ts`
- `lib/server/usage.ts`
- `lib/serverAuth.ts`
- `supabase/phase1/20261226000500_add_existing_member.rollback.sql`
- `supabase/phase1/20261226000500_add_existing_member.sql`
- `supabase/phase1/20261226000600_legacy_triage.rollback.sql`
- `supabase/phase1/20261226000600_legacy_triage.sql`
- `supabase/phase1/20261226000700_owner_maintenance.rollback.sql`
- `supabase/phase1/20261226000700_owner_maintenance.sql`
- `supabase/phase1/20261226000800_storage_usage.rollback.sql`
- `supabase/phase1/20261226000800_storage_usage.sql`
- `supabase/phase1/20261226000900_authorization_facts.rollback.sql`
- `supabase/phase1/20261226000900_authorization_facts.sql`
- `tests/db/phase1-operations.test.mjs`

## R10 修正交接（2026-12-25）

本次在共同 checkout 保留所有既有未提交工作；僅修復 R10 範圍。最新命令與精確數量見 [REVIEW_R10](REVIEW_R10.md)，上方驗證表保留為前次歷史。官方行為依 §1.1–1.2、§2.1、§6.3–6.4；沒有重訂產品決策。

- 歷史整理：SQL 回傳前隔離未知歸屬紀錄，只有 active Owner 可經已稽核 RPC 列出／指派；兩組管理員皆驗證清單為空、按 ID 指派至本組亦拒絕。原測試允許全域清單，依 R10 明示更正該錯誤預期。`lib/server/legacy.ts` 僅走受控 RPC、投影最小欄位並拒絕錯誤回應；管理 UI 說明此邊界，未增加表級 fallback。
- ledger：撤銷 authenticated 直接 DML，NOLOGIN／NOBYPASSRLS 專用 writer 僅增加 ledger 權限；目標 ACL／RLS 與 actor／target／member 檢查保留。舊測試改由檢查受限角色屬性及 target ACL 實際拒絕，取代僅判斷 INVOKER 字樣，沒有移除授權斷言。
- 分次提交：成功列保存逐項狀態；同 plan 重播零新增，新 plan 明確確認只補 pending；零寫入 preview 不封鎖後續確認，累計收據／changes 原子更新。SQL 僅測 memo subset，正式 settings 等未接通。
- MOCK：每區／全域 rows、places、receipts、changes、bytes 上限，固定伺服器 TTL、rate limit、預覽與歷史上限；假時鐘及小額度驗證超限不部分發布，到期釋放與舊批次安全撤銷。詳見 [ImportService](../../ai-import/IMPORT_SERVICE.md)。

Owner 已回報正式 NULL-group trips 為 0；本次沒有連 production 查詢。Data API 仍 OFF、hotfix-first，所有 SQL 保留 DRAFT／schema fingerprint 限制；未套 SQL、未部署、未讀真實環境檔與憑證。管理畫面三主題／手機完整驗收仍待協調者，這次 E2E 僅限 ai-import project。
