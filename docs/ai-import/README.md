# AI 匯入交付索引

依據產品規格 [§6.1–6.5](../spec/Trip_Record_Phase_1_2_Spec.md)，供 Phase 3 接線前離線使用。全部示例為合成教材。

| 交付物 | 狀態 | 用途 |
|---|---|---|
| [IMPORT_SCHEMA.json](IMPORT_SCHEMA.json) | IMPLEMENTED / LOCALLY TESTED | draft 2020-12 結構白名單與 x-import-contract 語意 profile |
| [CHATGPT_IMPORT_GUIDE.md](CHATGPT_IMPORT_GUIDE.md) | IMPLEMENTED / LOCALLY TESTED | 不需 repo 的完整欄位、規則、貼用提示及 Owner 操作指南 |
| [EXAMPLE_KOREA_TRIP.json](EXAMPLE_KOREA_TRIP.json) | IMPLEMENTED / LOCALLY TESTED | 首爾＋釜山五天、20 列合成範例 |
| [共用 validator／planner](../../lib/domain/import-contract.ts) | IMPLEMENTED / LOCALLY TESTED | 純函式；不寫入資料庫 |
| [本機 CLI](../../scripts/import/validate-import.mjs) | IMPLEMENTED / LOCALLY TESTED | 同一路徑驗證；空合成狀態 preview；不連線 |
| [離線測試](../../scripts/import/validate-import.test.ts) | IMPLEMENTED / LOCALLY TESTED | 每 kind 正反例、所有 JSON 範例雙重驗證、CLI |
| Phase 3 UI／endpoint／transaction writer 接線 | NOT STARTED | DESIGN：授權、預覽確認、持久化、版本與復原 |

本機檢查：`node scripts/import/validate-import.mjs docs/ai-import/EXAMPLE_KOREA_TRIP.json`。
結構成功 exit 0；預覽 19 pending_review、1 rejected（空狀態沒有 demo 清單），applied_count=0。

Schema 的標準 assertion 描述結構；日期／時區／HTTPS format 與 x-import-contract 必須配合 validator，才能完整驗證相依圖、日期順序、DST、UTF-8 bytes、UTF-16 字串長度與深度。標準 JSON Schema 引擎單獨使用並非完整語意驗證。

正式 schema **DRAFT — NOT RECONCILED WITH PRODUCTION SCHEMA**；未驗證 DB 欄位不可當成已部署。hotfix 是安全基線，Supabase Data API 目前由 Owner 關閉。本交付不呼叫服務、不調整設定。

## 驗證記錄

2026-12-25，本機離線檢查（均 exit 0）：

- `npm test`：462 passed、0 failed。
- `npm run test:scripts`：94 passed、0 failed（含匯入相關 25 項）。
- `npm run typecheck`：通過。
- `npx --no-install eslint lib/domain scripts/import`：通過。
- `git diff --check`：通過。
- CLI 完整範例：驗證成功，19 pending_review、1 rejected、applied_count=0。

測試 runner／CLI 子行程需在允許本機 child process 的環境執行；受限沙箱會 EPERM。未執行 e2e（本任務不需要）。LOCALLY TESTED 不代表正式 schema／服務／資料隔離已驗證。
