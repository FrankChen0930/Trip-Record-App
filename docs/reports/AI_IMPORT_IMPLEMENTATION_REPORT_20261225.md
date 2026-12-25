# AI Import 實作報告

日期：2026-12-25。依 coordinator 確認的 FACTS3 與交付文件彙整；本次只寫文件，產品測試結果為轉錄，沒有重跑測試、build、e2e、連線遠端、套 SQL、部署或 Git 提交。

**IMPLEMENTED / LOCALLY TESTED；真服務 INTEGRATION TESTED／產品 PRODUCTION VERIFIED 尚未成立。** 韓國行前可用離線契約與 MOCK 預覽；尚不能寫入真旅程。`NEXT_PUBLIC_FEATURE_AI_IMPORT` 預設 off；畫面明示「預覽模式：尚未連接正式資料」。

## 架構及六項原則

`lib/import/service.ts` 重用既有 `parseImport/planImport/planMerge/makePreview`，不另造 Schema 或敏感欄位規則。ImportAuthorizer、ImportRepository、Clock、IdGenerator 是 ports；目前只有 MockImportAuthorizer／InMemoryImportRepository。server actions 與 UI 共用服務，cookie 隔離的是 MOCK workspace，不是已驗證身分。契約 1.0 實際 17 kinds，以現行 `importKinds` 為準；舊報告 18 kinds 是過時描述。

| 規格 §6.1 六項定案 | 本機實作對應 §6.3 | 尚缺 |
|---|---|---|
| AI 自主權 B | 安全低影響新增；正式行程／settings 等需 plan-hash 確認；禁權限／成員／刪除／實支／假造訪 | 真 session authorizer、正式 writer |
| 重複資料 B | 可靠識別碼才配對，只補允許空欄；0／false／已清空／N/A／locked 受保護，非空衝突保留 | DB field-state metadata／完整 adapters |
| 多套方案 | `plan_draft` 與正式安排隔離、相依規劃可測 | 完整方案比較／正式切換不是本服務交付 |
| 時效性 B | 保留 sources／checked dates，不把未知當已查證；外部指令只視為資料 | 真重新查證／MCP 尚未接 |
| 復原 C | receipts、changes、batch undo，保護後續修改／引用／付款；重複 undo 無額外效果 | 通用回收桶、重要歷史與正式版本完整產品接線 |
| 個人偏好 | 另授權 personal scope，不能借 trip batch 讀寫本人偏好 | 真本人授權與撤銷流程 |

## 分類、模式與交易契約

NEW／FILL_BLANKS／DUPLICATE／CONFLICT／REQUIRES_CONFIRMATION／REJECTED 互相區分。未知 kind、敏感資料、刪除及管理操作等可在 parse 整份拒絕並回 JSON path；planner 對既有非空差異及不可靠同名／分店配對保留 CONFLICT，不以確認任意覆寫。

`direct` 只執行允許安全列；`preview` 對應 preview_then_apply；`mixed` 分安全與待確認列。atomic 為可信呼叫端選項，不來自檔案；確認前零寫入，相依群共同成功或 rollback。MOCK UI 三模式都先展示預覽，按「驗證並預覽」不寫入。

確認 hash 綁 actor、target、內容、舊版本、逐項差異與選取範圍，每次 apply 重算及重新授權；變更後重預覽。同 `(actor,target,request_id)` 相同內容重送回既有收據、不同內容衝突；每次 replay/history/undo 仍驗權。repository 必須在單一交易內 CAS、寫入及保存收據，MOCK 的原子性不能代表真 DB 已接。

receipt 保存 batch、來源、分類／實寫計數、逐列 client_ref、target ID、動作、警告、衝突、可重試性與撤銷資格，合計對得上輸入。R10 已改逐項 commit state：先前安全列成功後，後續明確確認只補 pending；同 plan 重播零新增，零寫入 preview 不再封鎖確認（§6.4）。

undo 先查目前值與引用，只撤本批新增且未使用的關聯、或仍等於本批寫入值的補空；後續編輯、安排、心得、引用、付款保留並回原因，不覆蓋他人工作（§6.5）。

## Ledger draft、R10 與 MOCK UI

`supabase/phase3/20261226000400_import_batches.sql` 及 rollback 為 DRAFT。SECURITY INVOKER apply RPC、ledger 受保護；R10 撤 client 直接 DML，專用 NOLOGIN／NOBYPASSRLS writer 保留 actor／target 與目標 ACL/RLS 檢查。只有 actor-owned memo 的 note／guide／checklist 新增 subset；fill 因 field-state metadata 未核實而拒絕，不是所有 kinds 的正式 DB adapter。

R10 另外修正 MOCK 無上限問題：每工作區／全域 rows、places、receipts、changes、bytes caps、固定 TTL、rate limit、預覽／歷史上限。這是 mock 資源安全，非 §2.2 正式產品 quota。工作區最多 50、cookie／server 固定一小時期限；重啟／到期失去歷史，不是持久儲存。legacy triage Owner-only 修正見 Phase 1 報告。

LOCALLY TESTED：分類、可信／矛盾識別碼、空值保護、越權 nested scope、注入文字惰性、preview/hash 失效、相依交易、retry／分次確認／重播、receipt 與安全 undo、ledger DML 拒絕、MOCK 容量／TTL。mock e2e 覆蓋 flag-off、預覽／確認、錯誤／衝突、歷史／撤銷及手機流程；最終 integration 全套 235 passed／4 skipped／0 failed，不能說 235 都是 import tests。整樹 typecheck exit 0、696 unit／108 PGlite DB／141 scripts pass；詳見測試報告。

## 韓國行前真正可用的條件

BLOCKED：verified server authorizer＋caller scopes、真 DB adapter／完整多表交易、idempotency 約束與 CAS、持久 ledger、field states／來源／產品頁刷新、所有啟用 kinds 的 writer 必須接通；舊 CSV／Excel 尚未導向同服務，MCP endpoint／OAuth 尚未實作。真 staging 須驗 session、撤權、重播、交易失敗、多人版本衝突與 undo 後續修改保護，不能用 MOCK pass 取代。是否開放小 subset 應由 Owner 明確決定並另驗收，不能默認可正式匯入。

今天 ChatGPT 沒有 repo 存取時：由 Owner 提供 `docs/ai-import/CHATGPT_IMPORT_GUIDE.md`、`IMPORT_SCHEMA.json` 與合成範例，依契約 1.0 產生 JSON；未知資訊省略，來源／查證日據實，目標不猜、不含身分／confirmed 或敏感訂單。Owner 本機離線驗證：

```bash
node scripts/import/validate-import.mjs docs/ai-import/EXAMPLE_KOREA_TRIP.json
node scripts/import/validate-import.mjs /tmp/demo-chatgpt-output.json
```

CLI 只驗證／規劃，不寫 APP；pending_review 不等於 APP inbox／已匯入。修正 JSON 後仍待真 adapter 與 staging gate，不能請 ChatGPT 直接操作正式資料。旗標維持 off 是目前安全停用方式（規格 §0.3、§6.1–6.5、§7.2）。
