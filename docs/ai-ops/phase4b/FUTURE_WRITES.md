# 未來寫入契約，本輪不開啟

`contracts.ts` 定義型別；`parseInput` 在存取資料前固定拒絕 add_candidates、create_plan_draft、list_activity、undo_action，回 WRITE_TOOLS_DISABLED。沒有實作或呼叫任何寫入工具、通用 create_plan、排入或正式方案切換。本輪唯讀通過不構成寫入授權。

| 操作 | 未來必備條件 | 範圍 |
| --- | --- | --- |
| add_candidates | 明確指定 candidates、clientRef、selectedRefs；可信任 App 預先核發的 authorizationId 與範圍；tripId、expectedVersion、requestId | 只新增已確認候選；不可把貼上內容／預覽當成同意 |
| create_plan_draft | 同一 scope；明確名稱與 placements；每筆必有 candidateRef、planRef 和 day | 只建非 active 草案，active 固定 false；同旅程、三份方案上限不變 |
| list_activity | 目前已驗證 actor，tripId；onlyOwnUndoableImportBatches 固定 true | 只查本人、同旅程、可撤的匯入批次，不是通用 App 歷史 |
| undo_action | scope、batchId、receiptId；再次核對本人及可撤狀態 | 只撤本人、同旅程的可撤匯入批次，保留後續修改／他人資料／正式方案等保護 |

scope 的型別不代表收到 JSON 就已授權。未來實作必須從可信任 App 的確認紀錄驗證 authorizationId、actor、trip、指定候選集合、版本與有效期限，且操作當下重新授權；MCP 另需明確 grant，不能換成 human 通道繞過。

requestId 必須綁定同 actor／trip／內容／確認範圍。同批重試回同一張完整收據，不重複寫入；同 ID 換內容明確拒絕。保留完整收據、createdIds、版本與 protected／noop／replayed 結果，不能移除欄位或正規化差異以通過比對。history／undo 不接受任意操作 ID 冒充匯入 batch。

草案應沿受審查的匯入草案路徑評估。不得呼叫可能自動啟用的通用 create_plan；不得呼叫缺 planId 而回到正式方案的 placement 路徑。不得直接改正式行程。將來仍須保留 App／SQL 的重新授權、版本比對、同批重送、三份上限及全部 undo 保護。

人工貼入仍是「貼入 → 預覽 → 人工選取 → 確認」，預選 **0 筆**。本輪沒有修改 lib/import、匯入 UI 或既有 selection 行為，也沒有啟用任何寫入路徑。
