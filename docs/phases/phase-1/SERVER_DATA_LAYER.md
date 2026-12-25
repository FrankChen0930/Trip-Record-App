# Phase 1 伺服器資料層與管理操作

狀態：IMPLEMENTED / LOCALLY TESTED（合成資料）。所有新增 SQL 都是 DRAFT；尚未核對 production 逐欄 schema，不代表部署、正式 JWT/RLS 整合或上線核准。Data API 維持 Owner 關閉，hotfix 為先行安全基線。

## 可重用入口

`lib/server/index.ts` 匯出 `createRequestContext(req)`、`authorizeTripAction(ctx, tripId, action, resource?)`、Repository port、SupabaseRepository、MemoryRepository、穩定錯誤與輸入驗證。範例：

```ts
const ctx = await createRequestContext(req);
await authorizeTripAction(ctx, tripId, 'edit_itinerary');
// 資源操作只傳識別碼，owner/grants 由 Repository 查詢，不採請求自填身分。
await authorizeTripAction(ctx, tripId, 'remove_photo', { resourceId: photoId });
```

- `requireMember` 使用 caller JWT 的 `auth.getUser(token)` 驗證帳號，確認恰一筆綁定；回傳 verified userId，沒有 service-role client。新 context 經 `app_current_membership` 載入當前 active 成員與群組關係；每次 authorize 都重新取得 actor、trip、participant 與必要 resource facts。
- 新授權 service 呼叫 `lib/authz/policy.ts` 的純函式（其規則對應 permission-matrix），不以 client role、Origin 或前端快取作授權。MemoryRepository 是可變合成 fixture port，建構及讀取時複製資料。
- 未驗證／無 session 401；成員資格失效 403；隱藏與不存在旅程相同 `404 NOT_FOUND`；可見旅程的禁止操作 403；資料庫錯誤統一 503，不回上游細節。`dataErrorResponse` 與 `uuid`、`reason`、`jsonObject`、`boundedInteger` 可共用。
- SupabaseRepository 以 caller JWT 執行限欄 RPC／查詢，RLS 仍是第二道防線。依賴尚未上線的 Phase1 columns/RPC，不能拿到 hotfix-only production 啟用。NULL-group 不走普通授權入口。
- **DRAFT／刻意拒絕的能力**：尚無可信 lifecycle 欄位，Supabase trip facts 以 archived 限制一般寫入；這不是宣稱實際旅程已封存。不推測 legacy snapshot、uploader、expense author 或私人文件 grant；Supabase `resource()` 暫回 null，相關資源操作拒絕。MemoryRepository 可測完整 facts。待 schema/生命週期/作者契約核對後才能接通正式寫入。
- ImportService 後續在每個 preview/apply/undo 與交易內重新取得 facts，先授權再讀寫。這個入口不是交易、資料投影或寫入服務；不將完整 raw trip row 回給旁觀者，仍須使用既有限欄 RPC。
- **MCP**：目前 `ctx.channel='mcp'` 直接拒絕 `MCP_GRANT_REQUIRED`。未來受信任的 OAuth adapter 必須先以 `effectiveMcpPermission` 交集 owner grant、scope、旅程及確認條件，再接寫入服務；不能自行把 channel 改成 human。所有 context、clock、maintenance、audit、repository 都是內部依賴，不能從 JSON 反序列化。

## Hotfix 路由相容

`lib/serverAuth.requireTrip` 委派 `lib/server/hotfix.ts`，經純相容判斷 `lib/authz/hotfix.ts` 執行原來的 trip/group 檢查，並保留原 AccessError、403/503 回應。照片 presign、urls 與 object 透過原 guard 呼叫鏈使用新層；object 仍先讀 caller-scoped live photo，再核對其 trip 與 key；共用物件與刪除流程不變。Places 只查公共資訊，無私有 trip ownership，不額外加關係門檻。

這是 [API_SECURITY_MATRIX](../../hotfix/API_SECURITY_MATRIX.md) 的相容策略，不代表 hotfix 群組協作刪照片已符合 §1.2 uploader-only／organizer audit。嚴格 Phase1 API 與相容入口分開命名，不能把相容入口交給匯入或 MCP。

## 新增草稿與管理畫面

依序：hotfix → 001 membership → 005 add_existing_member → 006 legacy_triage → 007 owner_maintenance → 008 storage_usage → 009 authorization_facts。全部只在本機 PGlite 套用；不修改 migrations chain。

| 草稿 | 決策與規格 |
|---|---|
| 005 | Owner／對應群組指定 admin 才可加入既有、active、bound 的可見成員。只授普通 member，不改既有角色、不授平台資格；拒絕 self change；idempotent，只有首次插入寫 audit；鎖定後重驗權限。§1.1、§1.3、§2.1 |
| 006 | Owner／現任群組 admin 可經 audited RPC 看 NULL-group trip 與 owner-less favorite 的最小 id/name/title 清單；不提供內容。旅程僅可指派到可管理的群組，維持 private、關閉 legacy editing、不建立主辦或同行。無來源群組的收藏採較窄權限：只有 Owner 能指派給 active bound 成員。§1.1、§1.2、§7.2 |
| 006 undo | Owner 指定 assignment ID 與原因，compare-and-set 復原歸屬；若旅程已有主辦／同行或歸屬變更即拒絕；重試已完成 undo 無副作用。不恢復 legacy access／可見性。保留 assignment ledger 與 audit。§7.2 |
| 007 | 人類 Owner、單一 trip、預設唯讀摘要、15 分鐘／最多 30 分鐘。SQL 要求 verified JWT aal2 + 5 分鐘內 AMR；記錄進入、讀取、結束、逾時。MCP/OAuth client claim 拒絕。**stub 沒有 authenticated EXECUTE**，直到獨立人類通道與再驗證可被證明，避免一般 Owner JWT 被 MCP 重用。一般 RLS 與 MCP grant 完全不擴大。§2.2 |
| 009 | `app_trip_authorization_facts` 先確認當前 read permission，只回單趟關係 facts 與本人 participant，其他人的 organizer ID 隱藏；不存在／不可見回 null。旁觀者毋須獲 raw trips SELECT，亦不放寬原 RLS。§1.2、§2.1 |
| 008 | Owner-only audited 用量資料列 RPC，不含媒體 URL／私人旅程內容，不呼叫 R2/Storage。只使用已知照片索引欄位，未猜測 size column。§2.2 |

管理畫面沿用 `components/ui`、現有 CSS token、三主題、BottomTabs、繁中、載入／錯誤／重試與確認視窗，受 `NEXT_PUBLIC_FEATURE_PHASE1_MEMBERSHIP=1` 控制。加入既有成員只提供已可見名單；伺服器再次驗 active。待整理對 Owner/admin 開放；收藏指派與復原只對 Owner 顯示。確認操作保留原 session boundary，變更後 invalidate phase1 queries。未做瀏覽器驗收。

## 用量與未知值

`computeStorageUsage` / `loadStorageUsage` 計算 trip、group、uploader 與全站摘要；同個 storage key 在同一聚合內只計一次，外部 URL 不計自有 bytes，size 缺漏／不合法／衝突皆保持 unknown。支援原檔、縮圖、回收桶的 DRAFT metadata contract（原檔／縮圖各含回收桶，回收桶另列為其子集，不將三欄相加）；縮圖是否存在或回收狀態未蒐集時保持 unknown；不把 metadata 當供應商實際容量。無 uploader 資訊歸未知。警告預設 70/85/95，可注入遞增門檻與參考容量；超過容量仍只警告、沒有配額限制。

目前 DB adapter 缺可信 size／thumbnail／trash／uploader，UI 顯示筆數與未知容量。參考容量與警告輸入僅本頁預覽，未持久化平台設定。`at` 是本次取得資料的統計時間，不是 provider inventory timestamp。沒有資料庫容量、費用或 provider 用量宣稱。SQL 以目前群組歸屬聚合，不重算歷史帳務。

## 維護鎖、回退與限制

新增 RPC 共用 `app_phase1.require_operations()`：Phase1 state inactive 或存在全域 `phase1_maintenance_lock` 均拒絕。既有 rollback 會保存／撤銷所有 public RPC ACL；reapply additive SQL 也無法繞過鎖；既有 `maintenance_unlock.sql` 只恢復保存 ACL，不自動開放 stub。Owner session 維護和 DB-wide maintenance lock 是不同功能，前者不解除後者。

各 additive rollback 撤銷其 RPC，保留資料與 audit；007 rollback 結束尚未結束的 session。要復原資料歸屬須先使用 006 undo，檢查衝突後再停入口。009 → 008 → 007 → 006 → 005 反向停用；不要以 rollback 重啟失效授權。

仍待：production 逐欄 schema/ACL、Supabase 真 JWT/RLS、多人 PostgreSQL 交易與鎖、可信生命周期與資源作者、MCP OAuth adapter、Owner reauthentication/human-only channel、用量 metadata/設定持久化、逾時 audit 的主動排程與瀏覽器驗收。PGlite 是單 backend 排隊測試，不能宣稱多 session 並行已驗證。Maintenance SQL 逾時立即失效，expiry audit 在下次 status/read/end 才補寫。
