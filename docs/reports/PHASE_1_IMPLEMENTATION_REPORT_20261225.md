# Phase 1 實作報告

日期：2026-12-25。依 coordinator 確認的 FACTS3 與交付文件彙整；本次只寫文件，產品測試結果為轉錄，沒有重跑測試、build、e2e、連線遠端、套 SQL、部署或 Git 提交。

**IMPLEMENTED / LOCALLY TESTED；真服務 INTEGRATION TESTED／產品 PRODUCTION VERIFIED 尚未成立。** `feat/korea-upgrade-phase-1 @ fb1af82`＋本輪未提交工作；main 未動，Data API OFF。新增 SQL 全部 DRAFT，hotfix 仍須先行；不能直接在 hotfix-only 正式環境啟用 Phase 1 RPC。

## 伺服器資料層與 route delegation

`lib/server` 提供 request context、authorization service、repository port、caller-JWT SupabaseRepository 與合成 MemoryRepository，重用 `lib/authz` 決策。每次授權重新載入當前 actor／trip／participant／必要 resource facts，拒絕請求自填角色。無登入回 401、失效成員／禁止操作回 403；隱藏與不存在旅程同回 404，避免存在性外洩；資料層錯誤回 503 並去除上游細節（規格 §1.1–1.2、§2.1、A02/A05/A06/A07）。

`lib/serverAuth.ts` 的 requireTrip 委派 hotfix-compatible service；`API_SECURITY_MATRIX` 不變。照片 presign／urls／object 沿用 live photo、trip 與 key/reference 核對；Places 維持 hotfix bound-member 行為。相容入口不代表已完成 uploader-only Phase 1 媒體權限，不能交給 import／MCP 當較寬鬆入口。

Supabase adapter 尚缺可信 lifecycle，採保守 archived facts 拒絕一般寫入；這不表示真旅程已封存。無可信 uploader／expense author／private document grants 時 resource 操作拒絕，不以 storage path／當前使用者猜作者。MCP channel 目前拒絕，等待獨立 grant／OAuth adapter。

## Operations 與 SQL drafts

| 範圍 | 已實作／本機驗證 | 邊界與規格 |
|---|---|---|
| 005 add-existing-member RPC | 只允許 Owner／對應群組 admin 加入已可見、active、bound 的既有成員；鎖後重驗、普通 member、idempotent、首次 audit | 不授新平台資格、不改角色、不提供全站搜尋；§1.1、§1.3 |
| 006 legacy triage | R10 後未知歸屬 trip／favorite 僅 Owner 可列出、指派；最小欄位、audit、CAS undo | 群組 admin 清單為空、按已知 ID 亦拒絕；指派後 private，無推定 organizer／同行；§0.1、§1.2、§7.2 |
| 007 owner maintenance | 單 trip、人類 Owner、再驗證、預設唯讀、15 分鐘預設／30 分鐘上限、audit、end／timeout 的 SQL 設計 | BLOCKED：一般 authenticated 無 EXECUTE；UI stub，trusted human channel 未接；MCP 不得繼承；§2.2 |
| 008 storage usage | Owner-only audited 資料列 RPC；按 trip/group/uploader 聚合、物件去重、外部 URL 排除 | size／thumbnail／trash／uploader 不明顯示 unknown；只警告、無硬 quota；§2.2 |
| 009 authorization facts | caller-scoped 單趟最小 facts；本人 participant；其他 organizer ID 隱藏 | 不放寬 raw trips RLS；無權／不存在同 null；§1.2、§2.1 |

管理 Operations 區沿用繁中、components/ui、CSS tokens、三主題、BottomTabs 與 membership flag。storage 警告建議 70／85／95；未知容量不當 0，不阻止上傳。UI 門檻僅本頁預覽，尚未持久化；沒有 provider 實際用量／費用宣稱。maintenance 逾時立即失效，audit 在下次存取補記，尚無主動排程。

## R10 與負向測試

High：舊 triage 對所有群組 admin 暴露未知歸屬記錄，已修為 SQL 回傳前 Owner-only；server adapter／UI 同步，不加 table fallback。測試覆蓋兩組管理員空清單、按 ID 認領拒絕、Owner 指派／安全 undo（§1–2、§7.2）。

LOCALLY TESTED：跨群組／跨旅程、one-off 名冊隔離、removed／pending／unbound／suspended、organizer/member/admin/Owner、自改角色、邀請濫用、資源歸屬、維護鎖、rollback/reapply/unlock。PGlite 單 backend 排隊不是 PostgreSQL 多 session 並行證據。Import ledger、分次確認及 MOCK caps 的其餘 R10 修正見 AI import 報告。

## 驗證與未接線

最終 integration 整樹：`npm run typecheck` exit 0；ESLint 0 errors／5 warnings；`npm test` 696 pass；`npm run test:db` 108 pass；`npm run test:scripts` 141 pass；`npm run verify:isolation` exit 0；完整 mock e2e 235 passed／4 skipped／0 failed。這些是整樹總數，不能當作本批新增案例數；isolated build exit 0 由 coordinator 完成。本文件沒有執行上述命令。

BLOCKED／NOT TESTED：真 Supabase JWT/RLS、Phase SQL 部署、多人交易／鎖、真資源作者／lifecycle facts、完整 Phase 1 route 寫入、Owner 再驗證人類通道、維護 banner/end、storage metadata 與設定持久化、MCP、管理 Operations 真 staging／實機驗收。八表已 reconciliation 不代表新欄位已在正式存在；五表仍只有 fingerprint。安全 rollback 保留資料／audit 與撤權，未來按 009→008→007→006→005 反向停用；不以回退恢復失效授權（§7.2.7）。
