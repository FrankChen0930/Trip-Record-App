# 文件索引與閱讀順序

更新：2026-12-24。這裡是 Trip Record App 的現行文件入口，適用於人類與 agent。

2026-12-25 晨間交接（integration `779ad84`；最新日期紀錄優先於下方歷史摘要）：[Overnight development report](reports/OVERNIGHT_DEVELOPMENT_REPORT_20261225.md)、[無 repo AI handoff](reports/OVERNIGHT_AI_HANDOFF_20261225.md)、[Owner actions](reports/OWNER_ACTIONS_20261225.md)。Data API 保持 OFF；hotfix／Phase 1／2 SQL 未套用，全部產品驗證仍為本機，未部署。

## 先讀什麼

1. [STATUS](../STATUS.md) 頂部與最新日期紀錄，再讀 [AGENTS](../AGENTS.md)、[CLAUDE](../CLAUDE.md) 的工作規則。
2. [產品概覽](PROJECT_OVERVIEW.md)：使用情境與已確認方向。
3. [階段進度](phases/PROGRESS.md)、[已知問題](KNOWN_ISSUES.md)：完成、受阻與尚未驗證的邊界。
4. [目前架構](architecture/CURRENT_ARCHITECTURE.md)、[Schema](database/SCHEMA.md)：現況與推論。
5. 依任務讀開發、測試、營運文件；新 agent 再讀 [交接手冊](handoff/AGENT_HANDOFF.md)。
6. 開始新 Phase 前讀 [phase process](phases/README.md)，使用 [phase template](phases/PHASE_TEMPLATE.md)，由使用者與 ChatGPT 確認該階段設計。

## 文件地圖

| 領域 | 入口 |
|---|---|
| 產品與規劃 | [Overview](PROJECT_OVERVIEW.md)、[Roadmap](roadmap/ROADMAP.md)、[Human decisions](decisions/HUMAN_DECISION_LOG.md) |
| 架構與決策 | [Current architecture](architecture/CURRENT_ARCHITECTURE.md)、[ADR index](adr/README.md)、[Schema](database/SCHEMA.md) |
| 開發 | [Development guide](dev/DEVELOPMENT_GUIDE.md)、[Environments](dev/ENVIRONMENTS.md)、[Synthetic seed](dev/SEED_DATA.md) |
| 測試 | [Testing guide](testing/TESTING_GUIDE.md)、[Browser baseline](testing/BASELINE_RESULTS.md)、[Phase 0 infrastructure report](dev/PHASE0_REPORT.md) |
| 營運 | [Deployment](ops/DEPLOYMENT.md)、[Backup and recovery](ops/BACKUP_AND_RECOVERY.md) |
| 工作與交接 | [Phase process](phases/README.md)、[Progress](phases/PROGRESS.md)、[Template](phases/PHASE_TEMPLATE.md)、[Agent handoff](handoff/AGENT_HANDOFF.md) |
| 問題與研究 | [Known issues](KNOWN_ISSUES.md)、[MCP research](research/MCP_FEASIBILITY_2026-12-24.md) |
| Supabase | [Local infrastructure](../supabase/README.md)、[Legacy SQL](../supabase/legacy-migrations/README.md) |

## 證據與時效

Phase 0 狀態以 [Phase 0 完成報告](phases/phase-0/PHASE_0_COMPLETION_REPORT.md) 與 [驗收表](phases/phase-0/PHASE_0_ACCEPTANCE.md) 為準；本 repo 的 [Progress](phases/PROGRESS.md) 保存其 2026-12-24 摘要。舊報告描述的是各 worker 當時的工作範圍，不能用其中「未執行」否定後續已完成的 Git 備份或隔離 build。檢查結果均為既有報告的轉錄，文件工作不代表重新跑過產品測試。

完整 [Audit](/home/frank/projects/travel-record-project/audit-2026-12-24/TRIP_RECORD_PROJECT_AUDIT.md) 與 [AI handoff](/home/frank/projects/travel-record-project/audit-2026-12-24/TRIP_RECORD_AI_HANDOFF.md) 位於 repo 外；本機絕對路徑在 GitHub 不可瀏覽，不隨 clone 提供。不要將其私人附件或資料直接提交至公開 repo。

[舊架構藍圖](../REDESIGN_ARCHITECTURE.md)、[舊 Auth runbook](../P2_AUTH_RLS_RUNBOOK.md) 與 STATUS 下方保留歷史。舊 P0–P6 編號和本輪 Phase 0–6 不相同；舊 runbook 不是可直接執行的操作手冊，尤其不得照原樣執行 p2b。

公開文件只記錄變數名稱、合成案例、技術事實與決策；不得加入真實成員資料、金鑰、token、資料 dump 或備份內容。

2026-12-25：Phase 1 已整合 `hotfix-1.0-rc1`（本機 merge，待協調者 review／commit）；安全修補與部署限制見 [docs/hotfix/](hotfix/HOTFIX_1_0_ACCEPTANCE.md)。未操作 production／SQL／RLS。
