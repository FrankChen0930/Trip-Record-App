# Phase process

本輪使用 Phase 0–6；舊 STATUS／Redesign 的 P0–P6、migration p*.sql 是歷史命名，不可混用。

1. 先讀 [Progress](PROGRESS.md)、[Roadmap](../roadmap/ROADMAP.md)、[Known issues](../KNOWN_ISSUES.md) 與 [Human decisions](../decisions/HUMAN_DECISION_LOG.md)。新工作先確認前一期未完成事項與依賴。
2. 複製 [PHASE_TEMPLATE](PHASE_TEMPLATE.md) 建立該期計畫。由使用者與 ChatGPT 確認 Goal／Scope／Out of Scope／Acceptance Criteria 與必要設計；候選清單不等於核准實作。
3. 將已確認範圍交給實際 Codex CLI worker，明列 owned files、驗收與 commands。一個 checkout 一位 writer；review 需實際 exit status、diff、測試證據，Ruflo record 不代表已執行。
4. 區分 Proposed／Implemented／Verified／Blocked。記錄每個檢查的 command、環境、exit、數量、expected failures、skip、限制，不以 mock 或 dry-run 宣稱正式可用。
5. 產出 Completion Report，保留 Known Risks／Rollback Plan／阻礙與待決策；同步 Progress、Known issues、必要 ADR／decision log。未達驗收時明列 Partial／Blocked，不能僅因工具 ready 宣告完成。
6. 進入下一期前由使用者與 ChatGPT 決定範圍與接受的風險。commit／push／merge／deploy／production migration 永遠需要另行明確授權；階段結案不自動觸發這些操作。

報告只保留合成或去識別化證據。真實備份、Auth 資料、credentials 與無上限 artifacts 不放公開 repo。Phase 0 既有分工報告保留於 [Infrastructure report](../dev/PHASE0_REPORT.md) 與 [Browser baseline](../testing/BASELINE_RESULTS.md)，合併後狀態見 Progress。
