# Agent handoff

日期：2026-12-24。新 session 先恢復事實與邊界，勿從舊 roadmap 推斷未做或已做。

2026-12-25 晨間狀態指標：先讀 [Overnight report](../reports/OVERNIGHT_DEVELOPMENT_REPORT_20261225.md)、[AI handoff](../reports/OVERNIGHT_AI_HANDOFF_20261225.md)、[Owner actions](../reports/OWNER_ACTIONS_20261225.md)。目前 integration `feat/korea-upgrade-phase-1 @ 779ad84`、hotfix code `rc7 @ 9b5789c`／docs HEAD `0925902`；下方 Phase 0 branch／未授權 Phase 1／備份未執行等為舊快照，依新報告與最新 dated addendum 恢復。main 未動、Data API OFF、SQL 未套用，沒有真服務整合／實機驗收；僅執行 coordinator 已授權範圍。

## 恢復順序

1. 在 `/home/frank/projects/travel-record-project/my-trip-app` 讀 STATUS 頂部與最新 dated details，再讀 [AGENTS](../../AGENTS.md) 與 [CLAUDE](../../CLAUDE.md)。
2. 讀 [Docs index](../README.md)、[Progress](../phases/PROGRESS.md)、[Known issues](../KNOWN_ISSUES.md)、[Human decisions](../decisions/HUMAN_DECISION_LOG.md)。
3. 讀 [Phase 0 完成報告](../phases/phase-0/PHASE_0_COMPLETION_REPORT.md)、[驗收表](../phases/phase-0/PHASE_0_ACCEPTANCE.md) 與 [人工待辦](../phases/phase-0/HUMAN_ACTION_REQUIRED.md)；Phase 0 狀態以這些為準，不假裝已重新查證。
4. 按任務讀 [Architecture](../architecture/CURRENT_ARCHITECTURE.md)、[Schema](../database/SCHEMA.md)、[Environments](../dev/ENVIRONMENTS.md)、[Testing](../testing/TESTING_GUIDE.md)、[Backup](../ops/BACKUP_AND_RECOVERY.md)。
5. 檢查 branch／status／diff，保留原有 user tooling。新一期使用 [Phase process](../phases/README.md) 與 [Template](../phases/PHASE_TEMPLATE.md)；Phase 1+ 設計由使用者與 ChatGPT 確認。

## Git 與 writer

預期 branch：`feat/korea-upgrade-phase-0`（local only）；baseline tag：`baseline/pre-korea-upgrade-20261224` → `c3c6686`，tag 未 push。main／origin/main／production／last stable 在 facts 檢查時同為 c3c6686，dev HEAD 已有 Phase 0 基礎變更，勿將 dev HEAD 與 production 混為一談。

一個 checkout 只准一位 writer；需要並行寫入時用獨立 worktrees。AGENTS／CLAUDE 等仍是未追蹤 user files，是否公開提交待決定。文件更新不提供 commit／push 授權。

Claude Code 是互動協調與 review 入口；Codex CLI 是主要 implementation worker。工作必須明列 context、owned files、acceptance criteria 與 commands：

```bash
codex exec --sandbox workspace-write "Read AGENTS.md and STATUS.md. <scoped task, owned files, acceptance criteria, verification commands>"
```

繼承使用者 Codex model 與 ChatGPT login；等待實際 exit status 並檢查 diff／checks。Ruflo agent_spawn、routing record、adapter 存在或 login status 都不是 worker 執行或服務連線證據。`agent_execute` 用 Anthropic API，不是 Codex launcher。不要重複啟動 writer 或自動 daemon／AI sweeps。當前已是被指派的 Codex worker 時直接完成所屬範圍，不額外啟動第二個 writer。

## Ruflo memory 與報告

先 discover live `ruflo` tools／CLI；namespace **trip-record**，keys：`audit-2026-12-24-plan`、`audit-2026-12-24-result`、`phase-0-status`。只儲存已驗證、無 secrets／個資的摘要；memory 仍須與現有檔案核對，不因 key 存在宣稱讀過或更新過。

- Repo 外 audit 與背景：[Audit](/home/frank/projects/travel-record-project/audit-2026-12-24/TRIP_RECORD_PROJECT_AUDIT.md)、[AI handoff](/home/frank/projects/travel-record-project/audit-2026-12-24/TRIP_RECORD_AI_HANDOFF.md)，evidence 在同目錄 `evidence/`。
- Phase 0 報告：`docs/phases/phase-0/`（completion report、acceptance、AI handoff、human actions）。原始檢查輸出在 repo 外：`/home/frank/trip-record-backups/phase0-checks/`。
- Repo 報告：[Infrastructure](../dev/PHASE0_REPORT.md)、[Browser](../testing/BASELINE_RESULTS.md)、[MCP research](../research/MCP_FEASIBILITY_2026-12-24.md)。MCP 為研究轉錄，不代表 Accepted design。
- 私人備份：`/home/frank/trip-record-backups`，repo 外、mode 700。Git bundle 已驗還原；DB／R2／Storage 未執行。不能讀取其敏感內容來補公開文件。

## 硬性禁止與停止條件

- 不讀取／輸出／複製／載入真實 `.env.local` 或 `.env*`；不提交 secrets、真實成員姓名／暱稱／email、dump、Auth 資料、媒體與備份。repo 為 PUBLIC。
- 不操作 production data／settings、SQL migration／RLS 或遠端 link／db push；p2b **不得原樣執行**，inferred baseline 不得推 production。
- 不自動 commit／push／merge／deploy，不用正式服務 smoke test。雲端盤點與真實備份須另外取得具體授權；不得因設定存在而宣稱已連線。
- 本機 dev 只用 `npm run dev:isolated`；裸 dev／build 會載 dotenv。不得把 backfill-thumbs 當 smoke test。
- 不建立無上限 logs／screenshots／traces／backups；設定 max-bytes、保留與清理範圍。WSL vhdx 在 Windows **D:**，若 D: free **< 50 GB，停止大量寫入**；工具採 50 GiB reserve，Phase 0 budget 10 GB。歷史 79.1 GB 不是當前可用額度，必須重新量測。
- Docker 缺失、credentials 不可用、quota／磁碟不明時記 Blocked，不繞過 guard、不放寬 TLS、不將 loopback port 轉送 production。保留 Windows backup 與使用者工作。

目前尚無 Phase 1 執行授權。接手時先回報 Phase 0 Partial、阻礙與下一個已授權的具體任務。
