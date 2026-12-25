# Staging 重置、復原與名額切換

僅供 owner 後續操作隔離 **Trip Record Staging**。本次沒有 cloud 操作、Docker 啟動、build 或 e2e。Production Data API 維持 OFF；本文件不授權 production SQL。規格 §2.1、§7.2.7：回退不能重啟失效授權或公開媒體。

## 每次操作的 target guard

Operator 在私有 shell 由秘密管理器注入 `STAGING_DATABASE_URL`（database=postgres、帶 password 的 direct 或 Supabase pooler URL），`STAGING_PROJECT_REF`，以及 `TRIP_RECORD_FORBIDDEN_SUPABASE_REFS`（正式 ref inventory）。不 source `.env*`、不把 URL 放 flags、repo 或 shell history、不開 `set -x`。以下指令只使用 runtime 變數，未在本次執行。

所有 staging scripts 強制 `--target staging --project-ref`；host/user 必須精確對應 ref，且不得包含 forbidden refs；`VERCEL_ENV=production` 一律拒絕。拒絕 query／hash、缺 denylist、未知 flags、host lookalike。psql 用環境 PGDATABASE 傳連線，`-X` 不讀 startup file，ON_ERROR_STOP、TLS require、timeout，stdout/stderr 不透傳。CLI 僅 PASS/FAIL＋名稱。dry-run 也先驗 guard，且不啟動 psql。

```sh
node scripts/staging/staging-init.mjs --target staging --project-ref "$STAGING_PROJECT_REF" --layer hotfix_baseline --dry-run
node scripts/staging/staging-reset.mjs --target staging --project-ref "$STAGING_PROJECT_REF" --dry-run
node scripts/staging/staging-seed.mjs --target staging --project-ref "$STAGING_PROJECT_REF" --dry-run
node scripts/staging/staging-health.mjs --target staging --project-ref "$STAGING_PROJECT_REF" --dry-run
```

可重複 `--forbid-ref` 加額外私有 denylist；本文件不提交任何真 refs。禁止拿 production key／bucket／backup 資料來修補 staging。

## 全新建置／重建 B

先關 staging Data API／外部測試流量，確認 project ref、free plan、region 與無真資料。真 Supabase 自帶 auth/storage，**不要套 tests 的 PGlite stubs**；標準 managed schemas/roles／auth.uid 需可用。檢查 Storage policies 是受審 baseline（漂移會 abort），privileged SQL role 為 postgres。既有未知 public objects 先停下審查；init 在 public 已有表時拒絕。

```sh
node scripts/staging/staging-init.mjs --target staging --project-ref "$STAGING_PROJECT_REF" --layer hotfix_baseline
node scripts/staging/staging-seed.mjs --target staging --project-ref "$STAGING_PROJECT_REF"
node scripts/staging/staging-health.mjs --target staging --project-ref "$STAGING_PROJECT_REF"
```

init 按 SHA256 manifest 執行；B 內 00200 由 runner 包 transaction，其餘保留各檔本身交易。每檔成功才下一檔，**整批不保證原子性**。失敗時已 commit 的前置檔保留，Data API OFF、lockdown 保留；不要任意重跑整個 init。查明失敗檔與狀態後依正式 rollback 順序處理；合成 staging 可直接 guarded reset 後重建，不手改 fingerprint 或 source SQL。

SQL seed 重用現有合成資料：2 circles、admin、普通／未綁定 members、國內歷史／未來韓國旅行、行程／住宿（trip/day 唯一）、tickets、文字 payer/participants、photos synthetic keys。Auth fake users 不是 OAuth identities；owner 必須在私有 session 把實際 test Google actor 綁到核對過的合成 member，勿將 example.test 當可登入帳號。Seed 不上傳 R2／Storage bytes，也不改私有 project 設定。

A 重播只供隔離演練，會重現 insecure ACL，不能開 API；必要時先 `--layer legacy_baseline`，再 `--layer hotfix_baseline --from legacy_baseline`。不把 production 現況當作已套 B。

## Reset 與重新 seed

先保存無敏感的 manifest／SHA／case 摘要，停止 Preview 測試入口、暫停寫入、關 staging Data API。Reset **只能 interactive TTY**：需手動鍵入該 staging ref，不能 `--yes`、不能 pipe、不能只靠環境變數自動確認。輸入不符即退出，不執行 SQL。

```sh
node scripts/staging/staging-reset.mjs --target staging --project-ref "$STAGING_PROJECT_REF"
node scripts/staging/staging-init.mjs --target staging --project-ref "$STAGING_PROJECT_REF" --layer hotfix_baseline
node scripts/staging/staging-seed.mjs --target staging --project-ref "$STAGING_PROJECT_REF"
node scripts/staging/staging-health.mjs --target staging --project-ref "$STAGING_PROJECT_REF"
```

reset 先 relock private Storage media，保留 emergency lockdown，再清除 layer media policies／snapshot schemas，DROP/CREATE public（CASCADE，**所有 app 資料會丟失**），維持 managed Auth/Storage schemas。它不刪 Auth users／identities、Storage object rows／bytes、R2 objects、OAuth/provider 設定、Vercel vars 或既有 signed URLs。保留的外部 synthetic bytes 需 owner 私下按 staging bucket inventory 清理；未刪除的 URL 可能到期前仍有效。若需完整空白包含 Auth／Storage 服務狀態，建立全新 staging project，再套 B，不靠 SQL drop managed schemas。

只 reseed 已有 B 可重跑 seed；不覆寫既有 synthetic IDs 的業務欄位。Phase 1 已存在時 seed 會拒絕，防止 snapshot 缺少後加資料；要回到種子基準請 reset→B→seed。B health 檢查 full fingerprints、RLS、anon grants、publication 與 seed 下限；不代表 bytes、OAuth 或 PWA 已通過。

## 升級與回退演練

B＋seed 留證後，先核定 hotfix 驗收，再獨立演練現有 Phase 1/2/3：

```sh
node scripts/staging/staging-init.mjs --target staging --project-ref "$STAGING_PROJECT_REF" --layer upgrade --from hotfix_baseline --dry-run
node scripts/staging/staging-init.mjs --target staging --project-ref "$STAGING_PROJECT_REF" --layer upgrade --from hotfix_baseline
```

C 包含 Phase 1 全部編號 drafts（membership、00500–00900）、Phase 2 currency／bookings 及 Phase 3 import ledger，manifest `blocked` 為空，無需 partial override；SQL 可套用不等於完整產品或真服務驗收通過。不要在 C 跑 B health；用 Phase 1/2/3 人工矩陣與對應 local tests。不要授全部舊 admin 為 Owner，不把群組名單當歷史同行，不映射文字 payer/participants 成猜測身份。

B rollback/reapply 檔案順序在 `hotfix_baseline.json.rollback`：relock→005 rollback→006 rollback→002 rollback→001 safe rollback。若曾選用 optional 00400，另依 `optional.rollback` 在 core rollback 前還原其 snapshot；未執行 00400 就不可執行其 rollback（缺 snapshot 會拒絕）。僅 operator 受控 SQL session 按 manifest 逐檔執行，本次沒有提供 bypass guard 的遠端 rollback runner。core rollback 保留 RLS／anon revoke／私有 ACL snapshot，不還原 insecure legacy ACL；重套 B 只跑 B 相對 A 的五檔。urgent itinerary drop 不自動撤回。C 需先保存 receipts／安全撤銷匯入，再按 Phase 3 ledger→travel bookings→currency→Phase 1 00900→00800→00700→00600→00500→membership 各 rollback 的資料 gate 退回 B，不可直接套 B rollback；不確定／非空資料 gate 失敗就停，或丟棄合成資料 reset 重建。PGlite 自動演練包含安全 rollback→reapply，但不替代真 PostgreSQL／服務驗收。

## 暫停、名額切換與 teardown

Owner 決定：先 **pause PersonalOS**（不刪除），騰 Free active slot，再建立 Trip Record Staging。所有動作先私下核對 refs，production 永不 pause／delete。無付費升級，不用另一 org 規避同帳號 active 限額。

| 需要 | 可選操作 | 恢復方式 |
|---|---|---|
| 持續 staging 驗收 | PersonalOS 保持 paused，production＋staging active | 不影響 PersonalOS 保留資料，記復原期限與設定 |
| 暫回 PersonalOS | 先撤 staging 外部入口、保存合成版本摘要、pause staging，才 restore PersonalOS | 下次先 pause PersonalOS，再 restore staging，逐項重驗 guard／服務 |
| 僅離線開發 | staging paused，保留本機 Docker／PGlite | 不用流量保活、不升級方案；雲端案例維持 Not Tested |
| 不需保留 staging | owner 確認後可 teardown staging／刪 project，PersonalOS 保留 | 日後新建 staging＋B→seed；新 refs/keys 重配所有私有設定 |

Pause 不等於永久備份；owner 依當時 Dashboard 核對可恢復期限／限額，不承諾平台永遠保留。若 staging 被自動 pause：停止 Preview 重試流量，先確認 PersonalOS／active slots，restore staging 後檢查 API OFF、keys/URL、guard、manifest stage、publication、private buckets、OAuth callbacks、Protection、R2 token，再跑 B health／人工登入。若無法原地恢復，以全新 staging 重建，輪替只限 staging 的 keys／refs，重建 Preview，重跑未完成矩陣；不指向 production 暫代、不刪 PersonalOS 騰位置。

Teardown：先撤 Preview branch vars／舊 deployments／aliases 與測試 access，移除 staging OAuth callbacks／test client，撤 staging R2 token、清合成 objects／multipart，核對空後才刪 staging bucket；不要動共用 production client／account／bucket。Auth sessions／已簽 URLs／已下載副本分別處理。Owner 再決定 pause 或刪 staging project；保留 manifests 與無敏感摘要即可重建。所有平台操作與實際帳單／共用額度由 owner 核對，本次未執行。
