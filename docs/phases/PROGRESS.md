# Phase tracker

更新：2026-12-24。依 [Phase 0 完成報告](phase-0/PHASE_0_COMPLETION_REPORT.md) 與 [驗收表](phase-0/PHASE_0_ACCEPTANCE.md) 彙整。這是既有驗證轉錄，文件 worker 未重跑產品測試。

| Phase | 狀態 | 交付／阻礙 | 證據 |
|---|---|---|---|
| 0 | In progress／Partial（含 Blocked） | Git recovery 已驗；隔離工具與離線／mock 基線已建；Docker local Supabase、雲端盤點與資料備份還原未完成 | 下方狀態、infrastructure／browser reports |
| 1 | In progress（1.1 已實作／驗證） | A01 健康批次：lint 0 errors、production/full audit 0、mock 修復 P2-4／P2-5／KI-N1／P2-7；Auth／RLS 等後續尚未實作 | [Batch 1.1](phase-1/BATCH_1_1_HEALTH.md) |
| 2 | Not started | 資料模型與跨國基礎；詳細設計待確認 | Roadmap |
| 3 | Not started | 共用 import service／JSON；詳細設計待確認 | Roadmap |
| 4 | Not started | MCP／ChatGPT；hosting ADR 尚 Proposed | [ADR-0005](../adr/ADR-0005-remote-mcp.md) |
| 5 | Not started | 多幣別、maps、offline、旅遊功能；範圍待確認 | Roadmap |
| 6 | Not started | 整合、mobile、real-use acceptance | Roadmap |

## Phase 0 狀態

| 項目 | 狀態與限制 |
|---|---|
| 0.1 Git baseline | PASS；main／origin/main／production／last stable = c3c6686；local tag baseline/pre-korea-upgrade-20261224；bundle verify 與 temp clone tree 比對通過，未 push tag |
| 0.2 Cloud inventory | Partial；Vercel 入口、production commit／Git integration 確認；其餘 console、Supabase／R2／Google inventory 未驗證，credentials 讀取遭政策阻擋 |
| 0.3 Backup | Git：已執行、完整性與還原已驗；DB schema／data、R2、Supabase Storage：tools ready，未執行、未驗完整性、未驗還原；passphrase 尚未建立 |
| 0.4 Isolation | Partial；isolated wrapper、guard、inferred baseline、synthetic seed、PGlite 完成；Docker 未安裝，local Supabase reset／seed／Auth／Storage 未驗證 |
| 0.5 Baseline checks | typecheck PASS；unit 73/73；test:db 8/8；test:scripts 17/17；isolated placeholder build PASS；lint／audit 遺留問題未解 |
| Browser baseline | 22 cases × 3 projects = 66；49 pass、13 expected failures、4 skipped、0 unexpected failures；全為 mock backend |
| Local integration | 9 cases auto-skipped；localhost Supabase 不可達，不是通過 |
| Documentation／governance | 本次已建立 index、schema、architecture、roadmap、issues、ADR、handoff、decisions；沒有因此完成受阻的雲端或資料備份 |

## 基線比較與限制

稽核基準 c3c6686：unit 69/69；typecheck PASS；build 無 env 失敗（supabaseUrl required），placeholder build PASS；lint 170（71 errors／99 warnings，其中產品 33／8）；production audit 9（2 moderate／6 high／1 critical）。Phase 0 加 4 個 env cases 成 73；lint／production audit 數量未改善。full audit 含 dev 25，其中 2 critical（next、既有 eslint chain 的 cross-spawn）；Phase 0 dev dependencies 未新增有漏洞套件。

Mock expected failures：P0-1 ×6、P2-4 ×2、P2-5 ×3、KI-N1 ×2（舊標籤 P0-B1，severity P2）。skip 為 platform-specific。手機為 Pixel 7／iPhone 14 Chromium emulation；沒有實機、WebKit、真實 OAuth／DB／R2／CORS／Realtime 驗收。expected failure 不等於修復；build 不等於 live connectivity。

## 未完成與結案條件

Docker 安裝方式、PostgreSQL client、專用 backup credentials、使用者授權／執行雲端盤點、DB／R2／Storage 真實備份與隔離還原、verified dump、console 設定與 ChatGPT 帳號能力仍待處理。[OPEN decisions](../decisions/HUMAN_DECISION_LOG.md) 記錄人工事項；[Known issues](../KNOWN_ISSUES.md) 保存風險。不得把 Phase 0 標 Completed，除非對受阻項目補上實際證據或使用者明確接受縮限範圍。

[Infrastructure report](../dev/PHASE0_REPORT.md) 是該 worker 當時範圍；[Browser report](../testing/BASELINE_RESULTS.md) 是 mock smoke。兩者的「未執行」不能取代 facts 後續已確認的 Git backup 或 isolated build；也不能把後者推廣為真實服務驗證。

## Phase 1.1 更新（2026-12-24）

使用者已核准 project health 工作包；原 Phase 0 表保留歷史。型別、unit 81、DB 8、scripts 17、隔離 build 已通過；lint 為 0 errors／6 圖片 warnings，production／full audit 皆 0。完整 E2E 最終結果與證據邊界見 [批次報告](phase-1/BATCH_1_1_HEALTH.md)。沒有正式操作或 Git 提交，Phase 1 其餘工作包不因本批完成而視為完成。

2026-12-25：Phase 1 已整合 `hotfix-1.0-rc1`（本機 merge，待協調者 review／commit）；安全修補與部署限制見 [docs/hotfix/](../hotfix/HOTFIX_1_0_ACCEPTANCE.md)。未操作 production／SQL／RLS。

## 2026-12-25 — Phase 1 batch A：membership／invitations

已依 coordinator 核准範圍新增 hotfix 上層的 additive SQL、保留資料 rollback、typed RPC API 與合成 DB／API 測試；實際結果、規格對照與完成限制見 [batch A 報告](phase-1/MEMBERSHIP_INVITATIONS.md)。舊 admin 不升 Owner；新同行不由群組回填；既有 legacy_group_edit 保留過渡共編。新旅程以限欄 RPC 分享，資料分離不足處採較窄權限，Storage 保持封鎖待媒體批次。Owner 標記、6 趟舊旅程主辦／同行確認、逐欄正式 schema、真正多 session 競爭、UI／媒體／Realtime 等仍未完成，整體 Phase 1 維持 Partial。未讀真實環境檔、未連正式服務、未執行正式 SQL、未 commit／push。

Batch A 最終本機驗證：typecheck／指定 ESLint exit 0；unit 46/46、DB 59/59（本批 18）、scripts 69/69。scripts 在受限沙箱原有子程序遇 EPERM、4 fail，原測試於較寬鬆環境重跑全部通過。E2E 唯一一次 134 passed／4 既有 skipped／0 unexpected，清理 exit 0。完整命令與限制保存在上述 batch A 報告。

## 2026-12-25 — Phase 3 shared import（本機批次）

使用者已指派共用 ImportService、旗標預設 off 的 AI JSON MOCK UI、DRAFT 交易 SQL 與合成測試；實作／逐項驗收／完整命令與限制見 [ImportService completion report](../ai-import/IMPORT_SERVICE.md)。**IMPLEMENTED / LOCALLY TESTED；NOT integration tested，整體 Partial**。正式 session authorizer／DB repository 尚未接通；SQL 只驗證本人 memo 新增 subset，其他 kinds 與全部 fill 仍受 schema／field-state 缺口阻擋。不代表 Phase 3 可上線，沒有遠端、SQL 套用、commit／push／merge／deploy。

本批實際驗證：typecheck exit 0；指定 ESLint 0 errors／1 既有 warning；unit 58/58 files，最後 import-contract＋service 定向 49/49；DB 87/87（本批 6）；scripts 114/114。唯一 E2E 57 passed／2 既有 mobile-only skipped／0 failed，含新手機匯入與 flag-off；cleanup exit 0。scripts 最初受限沙箱失敗，較寬鬆本機重跑通過，未改弱測試。

## 2026-12-25 — Phase 2 Batch 2 K01 pretrip

依本批授權實作新旅程候選／多清單、五級投票、獨立方案與正式方案 CAS／快照；ImportService 保持 MOCK。實際檢查與限制見 [Batch 2 報告](phase-2/BATCH2_K01_PRETRIP.md)。真本機 Supabase pending Docker socket；無 migration 套用、正式連線或 Git 提交。**LOCALLY TESTED**：typecheck／ESLint exit 0（5 既有 warnings）；unit 709／DB 152／scripts 150 全過；完整 e2e 244 passed＋4 既有 skipped，最終定向 repeat-each=2 為 30 passed＋4 既有 skipped，兩次 cleanup exit 0。所有新 K01 手機／桌面案例皆通過。本機驗證與真服務驗收分開記錄。

## 2026-12-25 — Batch 4：K02→K03 實際紀錄與封存

依本次指派實作活動本人參與／分組、實際造訪與日確認防重、具原因／CAS／audit 的生命週期 RPC、分幣結清交易，以及獨立 LOCAL ONLY 私有照片路徑。實際命令、數量、回滾與完整檔案清單集中於 [Batch 4 報告](phase-2/BATCH4_K02_K03_RECORD_ARCHIVE.md)。真本機 Supabase／Storage／兩帳號持久化仍待 Docker socket 權限；R2 真實簽名 NOT VERIFIED。既有旗標、正式媒體封鎖、單一 writer 與不提交／不部署邊界保留，不能據此將整體 K01–K03 標示正式完成。
