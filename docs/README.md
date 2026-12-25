# 文件索引與閱讀順序

更新：2026-12-25。這裡是 Trip Record App 的現行文件入口，適用於人類與 agent。

2026-12-25 下午更新（優先於晨間報告與下方歷史摘要）：[獨立 AI handoff](reports/AI_HANDOFF_UPDATED.md)、[Owner 單一優先清單](reports/OWNER_NEXT_ACTIONS.md)、[Hotfix release readiness](reports/HOTFIX_RELEASE_READINESS_UPDATED.md)。integration 為 `fb1af82`＋未提交工作；RC8 candidate 為 hotfix `0925902`＋未提交 diff，rc7 tag 不變、無 rc8 tag。八表 reconciliation／P0-1／P0-2／legacy policy inventory／reconcile v2 已完成；Data API OFF、hotfix／Phase SQL 未正式套用，維持 **BLOCKED／NO-GO**。

本機成果為 IMPLEMENTED / LOCALLY TESTED；真服務 INTEGRATION TESTED／產品 PRODUCTION VERIFIED 尚未成立。Owner 回報的正式唯讀事實另標證據來源。這次是文件整理，沒有重跑產品測試。

| 最新報告 | 閱讀重點 |
|---|---|
| [Schema reconciliation](reports/SCHEMA_RECONCILIATION_REPORT_20261225.md) | 八表 identifiers 差異、七問題答案、已完成 aggregates／剩餘唯讀 gates |
| [Phase 1 implementation](reports/PHASE_1_IMPLEMENTATION_REPORT_20261225.md) | server layer、Owner-only triage、unknown usage／maintenance stub |
| [AI import implementation](reports/AI_IMPORT_IMPLEMENTATION_REPORT_20261225.md) | ImportService／MOCK、六項原則、未接真 adapter、今天離線 validator 用法 |
| [Test and resource status](reports/TEST_AND_RESOURCE_STATUS_20261225.md) | 兩樹最終數字、rc7 build 更正、資源／cleanup 邊界 |
| [Staging setup](ops/STAGING_SETUP_RUNBOOK.md)／[acceptance](ops/STAGING_ACCEPTANCE_MATRIX.md) | 固定 hotfix candidate SHA 後才真驗收；B/C 分階段，舊未 reconciliation 描述以最新 schema 報告校正 |

晨間 [Overnight report](reports/OVERNIGHT_DEVELOPMENT_REPORT_20261225.md)、[舊 AI handoff](reports/OVERNIGHT_AI_HANDOFF_20261225.md)、[舊 Owner actions](reports/OWNER_ACTIONS_20261225.md) 保留歷史，未結項目以新清單為準。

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

完整 Audit／AI handoff 與私人附件位於 owner 私有位置，不隨 clone 提供；不得將內容或私人備份目錄加入公開 repo。

[舊架構藍圖](../REDESIGN_ARCHITECTURE.md)、[舊 Auth runbook](../P2_AUTH_RLS_RUNBOOK.md) 與 STATUS 下方保留歷史。舊 P0–P6 編號和本輪 Phase 0–6 不相同；舊 runbook 不是可直接執行的操作手冊，尤其不得照原樣執行 p2b。

公開文件只記錄變數名稱、合成案例、技術事實與決策；不得加入真實成員資料、金鑰、token、資料 dump 或備份內容。

2026-12-25 下午：Phase 1 integration 已移植 RC8／R11／H14 修正，全部保留未提交；不能以 integration 測試替代 hotfix 固定 SHA 的 staging 驗收。安全操作仍依 [hotfix runbook](hotfix/HOTFIX_1_0_RUNBOOK.md)，不操作正式環境。
