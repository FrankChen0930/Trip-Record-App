# Agent handoff

日期：2026-12-25。新 session 先恢復事實與邊界，勿從舊 roadmap 推斷未做或已做。

2026-12-25 下午最新狀態：先讀 [獨立 AI handoff](../reports/AI_HANDOFF_UPDATED.md)、[Owner 下一步](../reports/OWNER_NEXT_ACTIONS.md)、[Hotfix readiness](../reports/HOTFIX_RELEASE_READINESS_UPDATED.md)、[Schema reconciliation](../reports/SCHEMA_RECONCILIATION_REPORT_20261225.md)、[Phase 1 implementation](../reports/PHASE_1_IMPLEMENTATION_REPORT_20261225.md)、[AI import implementation](../reports/AI_IMPORT_IMPLEMENTATION_REPORT_20261225.md)、[測試與資源](../reports/TEST_AND_RESOURCE_STATUS_20261225.md)。晨間報告保留歷史，不能覆蓋下午 facts。

integration `feat/korea-upgrade-phase-1 @ fb1af82`＋本輪未提交工作；hotfix `hotfix/1.0-security @ 0925902`＋未提交 RC8 diff，rc7 tag `9b5789c` 不變，沒有 rc8 tag。main／origin/main `c3c6686` 未動。已完成 P0-1 八表 reconciliation（81 欄／18 constraints／10 indexes）、P0-2、六 policies inventory、reconcile v2（543/543）；原始 metadata 只在 owner 私有位置。五表仍僅 fingerprint；新 Phase 欄位及 UUID default schema/ACL 不可推測已正式核實。

IMPLEMENTED / LOCALLY TESTED：RC8、Phase 1 server layer／Owner-only triage、ImportService MOCK 與 staging tooling。真服務 INTEGRATION TESTED／產品 PRODUCTION VERIFIED 尚未成立；正式唯讀 facts 為 Owner 回報。Data API OFF、Storage lockdown、R2 public delivery OFF，SQL 未正式套用，維持 BLOCKED／NO-GO；urgent Realtime drop 尚待 Owner。hotfix 候選固定 SHA／tag 後才做真 staging，不能以 integration SHA 替代。匯入今天只可離線 validator／MOCK，真 authorizer／DB adapter 尚未接。

本次文件任務不執行 build／e2e／產品測試、不連網、不讀真實環境檔／憑證、不修改程式／測試、不動未追蹤 user tooling。只允許指定報告與入口連結；後續任務以 coordinator 當次授權為準。

## 恢復順序

1. 在 `/home/frank/projects/travel-record-project/my-trip-app` 讀 STATUS 頂部與最新 dated details，再讀 [AGENTS](../../AGENTS.md) 與 [CLAUDE](../../CLAUDE.md)。
2. 讀 [Docs index](../README.md)、[Progress](../phases/PROGRESS.md)、[Known issues](../KNOWN_ISSUES.md)、[Human decisions](../decisions/HUMAN_DECISION_LOG.md)。
3. 讀 [Phase 0 完成報告](../phases/phase-0/PHASE_0_COMPLETION_REPORT.md)、[驗收表](../phases/phase-0/PHASE_0_ACCEPTANCE.md) 與 [人工待辦](../phases/phase-0/HUMAN_ACTION_REQUIRED.md)；Phase 0 狀態以這些為準，不假裝已重新查證。
4. 按任務讀 [Architecture](../architecture/CURRENT_ARCHITECTURE.md)、[Schema](../database/SCHEMA.md)、[Environments](../dev/ENVIRONMENTS.md)、[Testing](../testing/TESTING_GUIDE.md)、[Backup](../ops/BACKUP_AND_RECOVERY.md)。
5. 檢查 branch／status／diff，保留原有 user tooling。新一期使用 [Phase process](../phases/README.md) 與 [Template](../phases/PHASE_TEMPLATE.md)；Phase 1+ 設計由使用者與 ChatGPT 確認。

## Git 與 writer

目前 branch／候選以上方下午狀態為準；Phase 0 的分支與 baseline tag 為歷史，main／正式基準仍是 `c3c6686`。dev HEAD、未提交 diff、tag 與部署來源必須分別辨識，不能混同。

一個 checkout 只准一位 writer；需要並行寫入時用獨立 worktrees。AGENTS／CLAUDE 等仍是未追蹤 user files，是否公開提交待決定。文件更新不提供 commit／push 授權。

Claude Code 是互動協調與 review 入口；Codex CLI 是主要 implementation worker。工作必須明列 context、owned files、acceptance criteria 與 commands：

```bash
codex exec --sandbox workspace-write "Read AGENTS.md and STATUS.md. <scoped task, owned files, acceptance criteria, verification commands>"
```

繼承使用者 Codex model 與 ChatGPT login；等待實際 exit status 並檢查 diff／checks。Ruflo agent_spawn、routing record、adapter 存在或 login status 都不是 worker 執行或服務連線證據。`agent_execute` 用 Anthropic API，不是 Codex launcher。不要重複啟動 writer 或自動 daemon／AI sweeps。當前已是被指派的 Codex worker 時直接完成所屬範圍，不額外啟動第二個 writer。

## Ruflo memory 與報告

先 discover live `ruflo` tools／CLI；namespace **trip-record**，keys：`audit-2026-12-24-plan`、`audit-2026-12-24-result`、`phase-0-status`。只儲存已驗證、無 secrets／個資的摘要；memory 仍須與現有檔案核對，不因 key 存在宣稱讀過或更新過。

- Repo 外 audit、AI handoff、原始 evidence 與私人備份僅稱 owner 私有位置，不在公開文件記私人目錄或內容。
- Phase 0 歷史報告：`docs/phases/phase-0/`；目前產品成果與 gates 以上方下午報告為準。
- Repo 報告：[Infrastructure](../dev/PHASE0_REPORT.md)、[Browser](../testing/BASELINE_RESULTS.md)、[MCP research](../research/MCP_FEASIBILITY_2026-12-24.md)。研究不等於已接通服務。
- 真備份 reconcile v2 已完成；離線索引／物件相符不代表完整 Auth／Storage 服務 restore 或 543 照片真顯示已驗收；不要讀私人資料補公開報告。

## 硬性禁止與停止條件

- 不讀取／輸出／複製／載入真實 `.env.local` 或 `.env*`；不提交 secrets、真實成員姓名／暱稱／email、dump、Auth 資料、媒體與備份。repo 為 PUBLIC。
- 不操作 production data／settings、SQL migration／RLS 或遠端 link／db push；p2b **不得原樣執行**，inferred baseline 不得推 production。
- 不自動 commit／push／merge／deploy，不用正式服務 smoke test。雲端盤點與真實備份須另外取得具體授權；不得因設定存在而宣稱已連線。
- 本機 dev 只用 `npm run dev:isolated`；裸 dev／build 會載 dotenv。不得把 backfill-thumbs 當 smoke test。
- 不建立無上限 logs／screenshots／traces／backups；設定 max-bytes、保留與清理範圍。WSL vhdx 在 Windows **D:**，若 D: free **< 50 GB，停止大量寫入**；工具採 50 GiB reserve，Phase 0 budget 10 GB。歷史 79.1 GB 不是當前可用額度，必須重新量測。
- Docker 缺失、credentials 不可用、quota／磁碟不明時記 Blocked，不繞過 guard、不放寬 TLS、不將 loopback port 轉送 production。保留 Windows backup 與使用者工作。

Phase 1／ImportService 本輪既有成果已獲授權並留未提交；這不擴大到後續產品改動或正式操作。接手依最新報告與當次 scoped task 續行，不回到已過期的「Phase 1 未開始」假設。
