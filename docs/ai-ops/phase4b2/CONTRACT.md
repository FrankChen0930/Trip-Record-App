# 八個操作的本機契約

本次操作限工作樹 `/home/frank/projects/travel-record-project/my-trip-app-wt-4ab`、分支 `wt/p4bc-int`。來源分支證據與整合後證據分列於 [整合驗證紀錄](../phase4c/INTEGRATED_EVIDENCE.md)；真 p 指令統一見 [協調者命令](../phase4c/COORDINATOR_COMMANDS.md)。

這是受控 App 內部入口，不能從聊天直接操作 App。真正 MCP 一律 MCP_GRANT_REQUIRED，對外讀取入口對預留四操作仍回 WRITE_TOOLS_DISABLED。沒有 route、server 註冊、模型連線或服務金鑰。

| 操作 | 入口與輸入 | 安全輸出／狀態 |
| --- | --- | --- |
| list_trips | executeAppRead；operation、可選 limit/cursor | 沿原契約；摘要 timezone=null，不推算 Day／今天 |
| get_itinerary | executeAppRead；tripId、day 或 date、可選 draft id/name | 沿原契約；Day 0、當地曆日、跨日固定交通；不輸出票券／私人欄位 |
| list_candidates | executeAppRead；tripId、可選 limit/cursor | id/name/category，回收項目排除 |
| get_vote_summary | executeAppRead；tripId、可選 limit/cursor | 五級彙總；0 有效、未投不補 0，無個人票／身分 |
| list_activity | executeAppInternal 的 list_activity；operation、tripId、onlyOwnUndoableImportBatches:true | items 的 batchId/receiptId/requestId/undoableCount/protectedCount；僅本人同旅程尚有未撤項目的 import batch。完全受保護者仍可預覽理由；全撤批次不列出。最多讀 100 批，超出拒絕，不截斷成功 |
| add_candidates | 先 prepare，再獨立 App confirm，再 execute；詳見下文 | replayed、receipt 白名單；只新增已選有效候選，重複略過；不回填既有候選、不投票、不排正式行程，未知費用為 NULL |
| create_plan_draft | 預留 scope、name、active:false、placements（candidateRef/planRef/day/start/end） | DRAFT_IMPORT_UNSUPPORTED；尚未實作。任何輸入不寫入，包含 Day 0、錯誤參照、額滿或沒有 active plan；這些是拒絕測試，不能當作草案建立／上限驗收通過 |
| undo_action | prepare 精確 batchId/receiptId → App 顯示可撤與保護原因 → confirm → execute | replayed、undo 白名單；執行重算並使用原 app_import_undo，部分撤回及已撤重送不再改動 |

既有四個讀取操作的完整欄位／分頁／權限，沿用 [Phase 4B 契約](../phase4b/CONTRACT.md)。availableOperations 只列五項唯讀（含 list_drafts），不能當成本輪寫入 grant。`contracts.ts` 的 FutureInput 是舊的停用型別，不是新內部入口的執行契約；以下以 `internal.ts` 的 Preparation/Execution 為準。

## 內部確認與執行

prepare 輸入為 `{operation,scope:{tripId,requestId,expectedVersion},...}`。expectedVersion 是 version 入口回傳的完整 import snapshot **字串**，不是數字 Trip.version。候選為 `candidates:[{clientRef,name,category,mapIds?}],selectedRefs:[...]`；mapIds 只接受 google/naver/kakao/osm。所有輸入拒絕未知欄位，包含 actor/memberId/userId/channel/grant/confirmed/prompt。最多 100 筆；clientRef 唯一、selection 不重複且必須存在。沒有隱含全選，人工貼上預選仍為零。

prepare 回 authorizationId、tripId、operation、expiresAt、selectedRefs；候選預覽只含 clientRef/name/classification/selected；undo 預覽只含 safe undo。prepare 和 confirm 都不新增候選；測試驅動會明確另呼叫 confirm。**AI 提供的資料不觸發 confirm。** confirm 的 tripId/authorizationId 只由 App 使用者事件或明示測試驅動傳入，並非模型工具。execute 輸入為原 prepare 內容加頂層 authorizationId。

確認紀錄存在隔離測試新表。以 caller JWT 綁 Auth user、member、trip，另綁操作、原始內容、selection、完整 preview/undo、版本、requestId 及 10 分鐘期限。既有 `app_import.previews` 保留一小時 TTL，不用它冒充同意。刷新尚未成功的預覽使用新 ID，舊紀錄失效；舊畫面的 confirm 不能確認新內容。同 requestId 換內容或 selection 拒絕。未成功者到期／版本或保護集合變動需重新準備與確認。

同 actor/trip/requestId/內容/selection 成功後，重新驗證身分及權限再回原完整 receipt。成功重送可跨確認期限，不能新增批次；version 不用來改寫已成功結果。重送狀態在 `{replayed,receipt}` 外層，receipt 不增刪欄位、不重寫文字或 pending。完整收據只留服務內部比對；App 只回 batchId/receiptId/requestId/createdIds/updatedIds。來源由服務標記 ai/unconfirmed，不稱已查證營業資訊；不把缺費用改成零。

既有收據沒有另一個 receipt UUID，故 receiptId 明確使用 batchId；undo 仍同時要求兩欄相等，並核對本人同旅程完整 receipt。undo 白名單只有 undoableIds、noopIds、protectedRows 的 id/reasons，不回 fieldRestores 私人值。理由包含 voted/listed/placed/edited_later/private_notes_by_others/own_private_note/referenced_note/referenced_plan 等既有安全代碼，不回任何人的身分或內容。未認識的理由只顯示 referenced。

新 undo preview 模擬既有子項先撤順序，但仍以原 undo 為最後判定；新舊結果不同就整筆交易回復，不以預覽刪除受保護資料。未涵蓋的未來 FK 可能安全拒絕，不能為了撤完而移除保護。

內部入口保留 localImportEnabled 環境檢查及 app_import.state；不修改環境檔。每次 requireMember／createRequestContext，操作前後重查 actor、關係和原 import guard；維護授權不擴大寫入權限。測試專用 migration 不會出現在日常啟動／升級清單。
