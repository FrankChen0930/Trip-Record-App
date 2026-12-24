# 唯讀架構與安全審查報告

審查分支：`feat/korea-upgrade-phase-1`  
HEAD：`dcb07676a28910988fba5e98745a1e3c5f461837`

**結論：發現 3 項 High、4 項 Medium，尚不足以通過相關上線驗收。** 未發現已證實的 Critical。現有模組與 SQL 明確屬於未接入產品的草稿；以下區分契約缺陷與需要特定舊資料庫設定才會成立的漏洞。

未修改任何檔案、讀取憑證或連線遠端服務。指定範圍的 **302 項測試全部通過**；另外以純函式及記憶體 PGlite 重現下列問題。

## High

### H1．匿名存取沒有 restrictive fence；舊 PUBLIC grants 可讓匿名者修改角色

**位置：** [001_permission_model.sql:209](/home/frank/projects/travel-record-project/my-trip-app/supabase/drafts/phase1/001_permission_model.sql:209)、[同檔:211](/home/frank/projects/travel-record-project/my-trip-app/supabase/drafts/phase1/001_permission_model.sql:211)  
**規格：** §1.1、§2.1.2–3、A02／A06／A07。

草稿只撤銷 `anon,authenticated` 的表權限，新增的 restrictive policies 也只適用於 `authenticated`。授予 `PUBLIC` 的權限仍由 anon 繼承；既有 anon permissive policy 亦未受限制。表層級撤權也未處理既有欄位 grants。

**已重現：** 在 inferred baseline 加入舊 `GRANT SELECT, UPDATE ... TO PUBLIC` 與 anon `USING(true) WITH CHECK(true)` 政策，再載入完整草稿。切換至 anon 後，仍能：

- 讀取 `trip_members`。
- 將任一成員的 `platform_role` 更新為 `owner`。

這是具明確前提的漏洞；**未查證正式環境是否存在這些 grants/policies**。[MIGRATION_DESIGN.md:38](/home/frank/projects/travel-record-project/my-trip-app/docs/phases/phase-1/MIGRATION_DESIGN.md:38) 已提及 PUBLIC grants 待查，但草稿本身沒有阻擋或拒絕此狀態。

**建議修正：** 明確撤銷 PUBLIC 與匿名角色的表／欄位權限，加入 anon 全操作拒絕 fence；對未完成盤點的 ACL 設置遷移前置檢查。新增保留 PUBLIC grants、欄位 grants、anon 舊政策的回歸測試。

### H2．私人 memo 的作者被刪除後，內容會變成同行者共用

**位置：** [001_permission_model.sql:257](/home/frank/projects/travel-record-project/my-trip-app/supabase/drafts/phase1/001_permission_model.sql:257)、[baseline_inferred.sql:87](/home/frank/projects/travel-record-project/my-trip-app/supabase/migrations/20261224000000_baseline_inferred.sql:87)  
**規格：** §1.2 私人內容授權、§2.1.2、§7.2 歷史資料保護。

memo 政策把 `member_id IS NULL` 當作共用內容；既有 FK 卻是 `ON DELETE SET NULL`。因此 NULL 同時代表「原本共用」及「私人作者已不存在」。

**已重現：** 甲為同行者，乙擁有私人 memo。甲起初查不到該 memo；由管理端刪除乙的 member row 後，甲立即讀到其完整內容。普通 authenticated DELETE 雖被拒絕，管理服務或資料維護仍能觸發這條路徑。

**建議修正：** 用獨立 visibility 欄位表達共用狀態，保留作者固定 ID／墓碑資料，或採 `RESTRICT`。作者遺失的既有 memo 應隔離，不能自動共用。加入作者刪除後仍不可外洩的 SQL 測試。

### H3．匯入授權只檢查頂層 target，未限制內嵌清單目標

**位置：** [import-contract.ts:217](/home/frank/projects/travel-record-project/my-trip-app/lib/domain/import-contract.ts:217)、[同檔:269](/home/frank/projects/travel-record-project/my-trip-app/lib/domain/import-contract.ts:269)  
**規格：** §2.1.1、§6.3 權限交集、§6.4 明確目標與未授權資料拒絕。

`authorized()` 只驗證 `request.target`，`list_ids` 則直接進入新增或連結 operation。`ImportPermission` 沒有可表達清單歸屬的授權資料。

**已重現：** permission 只允許 `my-trip`，傳入：

```json
{
  "kind": "favorite",
  "payload": {
    "name_zh": "Demo",
    "list_ids": ["other-groups-private-list"]
  }
}
```

planner 仍輸出包含該外部清單 ID 的寫入操作。

目前沒有實際 writer，因此這是**授權契約缺口**；若後續 writer 直接信任 planner operations，就會越過核准目標。

**建議修正：** 在規劃與提交時解析所有 `list_ids`，驗證目前歸屬及寫入權限；將解析後的授權清單範圍納入 permission／preview binding。新增跨群組清單拒絕測試。

## Medium

### M1．同一收據重播阻斷「預覽後套用」與「僅重試失敗列」

**位置：** [import-contract.ts:240](/home/frank/projects/travel-record-project/my-trip-app/lib/domain/import-contract.ts:240)、[同檔:296](/home/frank/projects/travel-record-project/my-trip-app/lib/domain/import-contract.ts:296)  
**規格：** §6.3 三種模式、§6.4 重試與部分成功、C04。

任何先前 receipt 都直接回傳歷史結果及空 operations，沒有區分預覽、部分完成及最終提交。

**已重現兩條路徑：**

1. 保存 preview receipt，再以相同請求、有效確認 preview 套用：得到 `replayed`，operations 為空。
2. A 成功、B 標示 `retryable:true` 失敗；保存 receipt 後重試：B 永遠維持失敗，operations 為空。若刪除 A、只送 B，則同 request ID 因內容不同而衝突。

**建議修正：** 建立預覽／提交及逐列結果狀態；預覽不可作為已提交收據。保留成功列結果，允許同一批次安全重試失敗列，並以資料庫唯一約束保護提交。補齊上述兩條跨呼叫測試。

### M2．每晚報價被額外乘上參與人數

**位置：** [budget.ts:12](/home/frank/projects/travel-record-project/my-trip-app/lib/domain/budget.ts:12)  
**規格：** §4.2 計價單位與預估、B09／B11。

`unit === 'night'` 與每人計價採用相同乘法。

**已重現：** 一間雙人房每晚 KRW 100,000、四晚、兩名參與者，回傳 KRW **800,000**，而每晚整房報價應為 **400,000**。現有測試反而固定了這項行為。

**建議修正：** 每晚單位按晚數及房間數計價；需要每人每晚時另行明確建模。參與者分攤應在總價計算後進行。修正測試，涵蓋整房與每人每晚兩種報價。

### M3．`reopenTrip` 漏掉共同身分驗證條件

**位置：** [lifecycle.ts:22](/home/frank/projects/travel-record-project/my-trip-app/lib/authz/lifecycle.ts:22)  
**規格：** §2.1.1、§2.3、A02／A10。

重開函式自行重寫授權條件，漏掉 `account.emailVerified`。

**已重現：** 將有效主辦人的 `emailVerified` 設為 false：

- `canDeleteOrReopenTrip()` 回傳 `platform_inactive`。
- 相同 context 呼叫 `reopenTrip()` 卻成功產生重開版本。

**建議修正：** 共用無循環依賴的基礎身分／主辦人授權檢查，再進行生命週期轉換。加入未驗證帳號的直接 transition 測試。

### M4．付款事件碰到未入帳支出或移轉紀錄時，接受入帳會無效果返回

**位置：** [budget.ts:22](/home/frank/projects/travel-record-project/my-trip-app/lib/domain/budget.ts:22)  
**規格：** §4.2 實際支出、付款事件冪等、B09。

重複付款事件的檢查只比較金額、幣別與訂單，沒有確認既有 entry 為 `confirmed` 的 `expense`。

**已重現：** 既有相同 `paymentEventId` 的紀錄若為 transfer，接受付款後直接返回原 entries；`actualExpenses()` 仍為空。既有未確認 expense 也有相同行為。

**建議修正：** 冪等成功必須確認既有紀錄是有效已入帳支出；其他狀態應明確衝突，或透過受控確認流程處理。新增未確認支出、transfer、repayment 的事件碰撞測試。

## 尚無實作或缺少必要測試的規格要求

下表列出指定範圍的缺口；文件已有說明的延後串接項目仍需列入驗收，不能以純函式通過取代。

| 規格 | 缺少的實作／測試 |
|---|---|
| §1.1 權限表 | 尚無完整的平台停權、解散群組、移除普通成員操作契約；缺「不可移除／變更管理員」及移除時列出剩餘旅程權限的測試。 |
| §1.1–1.2 名冊與本人支出 | 最小 nickname/avatar 名冊投影尚未實作；缺己無法列出群組名冊的實際 SQL/API 驗證。`canEditSharedExpenses` 也沒有支出作者參數，尚無「只可修改本人支出」的可執行檢查。 |
| §1.2 分享欄位 | 只有頂層欄位名稱清單。`trip_shared_content` 使用任意 JSONB，遞迴序列化器尚未實作；缺嵌套訂位碼、票券 URL、私人來源及草稿的外洩測試。 |
| §1.3 邀請 | 九種組合有純函式測試；缺真正 accept／approve／revoke 交易服務、token 查找驗證及批准者權限與提交同步的測試。 |
| §1.3 最後一席 | 現有測試是本機 CAS 模擬與單連線過期版本檢查；缺兩個 PostgreSQL session 同時接受／批准，以及接受與撤銷競爭的測試。 |
| §1.3／A04 綁定 | 缺持久化綁定交易，以及兩帳號同時認領、唯一鍵衝突後歷史帳務與票券保持不變的驗證。舊 PIN 停用目前只有拒絕 helper，未接入舊產品入口。 |
| §2.1 | SSR 驗證、七支既有路由、瀏覽器 CRUD／CSV、Storage／R2／Realtime、匯出、登出與撤權快取清理皆未接入這套授權。缺偽造 client role 的產品邊界測試。 |
| §2.2 維護 | 缺真實重驗證證據驗證、進入／讀取／寫入／結束／逾時稽核，以及畫面提示與結束操作。`auditRequired`／audit flag 尚無落盤保證。 |
| §2.3 | 缺完成、封存的受控轉換函式與持久化 CAS；現有測試直接填寫狀態。缺排程與手動轉換競爭測試。 |
| §6.3 | 個人歷史／偏好仍是單一布林授權，缺本人、資料類別、用途、期限與撤銷契約；MCP grant 尚未與匯入逐列操作整合驗權。 |
| §6.4 | 缺持久化冪等約束、提交結果收據、真實相依資料 rollback、回應遺失後重試及逐列失敗重試。現有 `failedRefs` 是規劃階段模擬。 |
| §4.2 | 精確金額、分幣加總與尾差規則有測試；付款轉帳務目前固定均分，缺自訂分攤／零元份額輸入、退款與更正關聯，以及資料庫付款事件唯一約束。 |

## SQL 專項核對結果

- **表與操作覆蓋：** inferred baseline 與新增的 25 張表都有 RLS／讀取政策；authenticated INSERT／UPDATE／DELETE 全面拒絕。目前未發現可用的 authenticated `WITH CHECK` 搬移資料列或自升權限路徑。
- **SECURITY DEFINER：** 留存函式均設定 `search_path=pg_catalog,public`；內部 reservation／trigger 撤銷 client EXECUTE，其餘 helper 明確撤銷 PUBLIC／anon EXECUTE。未發現目前政策間的遞迴循環；此結果依賴受控 definer ownership，測試未驗證正式角色配置。
- **與 legacy p2b 比較：** 草稿避免了全域刪政策、任意登入者改角色／群組、無群組旅程開放全站及漏管 `wish_places`。但 H1 證實匿名舊政策與繼承權限仍可能留下通道。
- **驗證界線：** 現有七項 SQL 測試在 PGlite／inferred baseline 通過；尚不能證明正式 grants、既有 RPC／views、Supabase Auth、Storage 或 Realtime 已隔離。