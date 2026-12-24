# HUMAN_ACTION_REQUIRED — Phase 0

- **日期：** 2026-12-24
- **適用分支：** `feat/korea-upgrade-phase-0`（只在本機，沒有 push）
- **說明：** 以下都是 Agent 依安全規則**不能代為執行**、或**缺少權限、工具**的事項。
- **重要：** 請**不要**把密碼、Token、API Key 貼到對話中。需要憑證的步驟，一律寫進本機的忽略檔，由腳本自行讀取。

## 優先順序總覽（2026-12-25 owner-run 最新更新）

H4、H5-DB、H5-R2、H5-Storage 的備份與完整性均 **DONE**；R2 sample restore **PASS**。H6 Docker 安裝 **DONE**，完整 stack 決策待辦。DB isolated restore PASS；app usability 未驗證。

| 順序 | Owner action | 狀態 |
|---|---|---|
| 1 | Docker DB restore drill：synthetic → real | PASS；下一步 real column catalog 核對 |
| 2 | storage schema pg_policies listing：policyname, permissive, roles, cmd, qual, with_check | Phase 1 cleanup 所需；lockdown 必須保留 |
| 3 | Auth users／identities export decision | 待決策 |
| 4 | 完整本機 media restore | 可選；sample PASS |
| 5 | local Supabase：docker group／rootless／sudo-only | 待決策；不自動更改權限 |

其他 H1、H7–H11 後台／離線副本／治理事項依原條目追蹤。Data API 必須保持 disabled，至 hotfix RLS 套用並驗證後由 owner 開啟。

詳見 [MEDIA_BACKUP_RUNBOOK](../../ops/MEDIA_BACKUP_RUNBOOK.md)、[RESTORE_DRILL_RUNBOOK](../../ops/RESTORE_DRILL_RUNBOOK.md)。下列 2026-12-24 條目保留作歷史；凡涉及 REST 盤點、passphrase-file、缺 client 或舊還原流程者已被本次指引取代。

---|---|---|---|---|---|
| H1 | 把 `.env.local` 備份到密碼管理器 | 本機 | 無 | 否 | 復原能力 |
| H2 | 決定是否讓 Agent 執行唯讀雲端盤點，或自己執行 | 本機 / Claude Code | 無 | 否（唯讀） | 0.2 Supabase/R2 盤點、真實 schema 欄位核對 |
| H3 | 在 Supabase Dashboard 確認專案狀態與備份 | Supabase | 無（只查看） | 否 | 0.2 / 0.3 |
| H4 | 安裝 PostgreSQL client（`pg_dump`、`psql`） | WSL（需要 sudo） | 無 | 否 | 0.3 DB 備份、schema baseline |
| H5 | 建立專用的備份憑證檔，並執行 DB、R2、Storage 備份 | 本機 | 無或極低（R2 egress 免費） | 否（唯讀） | 0.3 全部 |
| H6 | 安裝 Docker（擇一） | Windows 或 WSL | 無（Docker Desktop 個人使用免費） | 否 | 0.4 本機 Supabase、還原演練、`tests/e2e-local` |
| H7 | 在 Vercel Dashboard 查看專案設定 | Vercel | 無 | 否 | 0.2 Vercel |
| H8 | 在 Cloudflare Dashboard 查看 R2 | Cloudflare | 無 | 否 | 0.2 R2 |
| H9 | 在 Google Cloud Console 查看 API 與帳單 | Google Cloud | 無（只查看） | 否 | 0.2 Google |
| H10 | 確認 ChatGPT 帳號能否新增自訂 MCP | ChatGPT | 視方案 | 否 | Phase 4 可行性 |
| H11 | 決策事項（repo 公開狀態、是否 commit AI 工具檔等） | — | — | 視決定 | Phase 1 規劃 |

---

## H1. 把 `.env.local` 備份到密碼管理器

- **目的：** `.env.local` 是正式環境憑證的唯一本機副本，不在 Git 裡，Agent 依規則不能讀取或複製。電腦或 WSL 損毀時，需要它才能重建開發環境。
- **步驟：**
  1. 在 WSL 中用你習慣的編輯器開啟 `.env.local`。
  2. 把每個變數存進密碼管理器（例如 Bitwarden 或 1Password 的 Secure Note）。
  3. 不要存到雲端硬碟的明文檔案，也不要貼到任何 AI 對話。
- **費用：** 無。**正式環境變更：** 無。
- **完成後驗證：** 密碼管理器裡能看到所有變數名稱：`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`NEXT_PUBLIC_R2_PUBLIC_URL`、`NEXT_PUBLIC_GOOGLE_MAPS_KEY`、`NEXT_PUBLIC_GOOGLE_MAP_ID`、`GOOGLE_PLACES_API_KEY`、`R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET`、`ALLOWED_ORIGINS`（以實際存在的為準）。
- **影響：** 災難復原。

## H2. 舊雲端盤點流程已停用

Production Data API 已由 owner disabled，必須保持。**不要執行**舊 `scripts/ops/cloud-inventory.mjs`，也不讓 Agent 讀取正式設定或連線雲端。DB 盤點改用 owner 已有加密 dump 的本機串流檢查；R2/Storage 使用新的私有 config 與專用 API，由 owner 執行。已確認 facts 見本文件 addendum。

## H3. Supabase Dashboard 檢查（只查看，不修改）

- **目的：** 確認專案是否被暫停，以及方案、region、備份能力、權限現況。
- **步驟：**
  1. 登入 <https://supabase.com/dashboard>，選擇 Trip Record 專案。
  2. **Project Settings → General：** 記下 Region、專案狀態（Active 或 Paused）。如果是 Paused，**先不要**自行還原，記錄下來即可；還原屬於正式環境操作，要另外確認。
  3. **Organization → Billing：** 記下方案（Free 或 Pro）。
  4. **Database → Backups：** 記下有沒有每日備份或 PITR（Free 方案通常沒有自動備份）。
  5. **Authentication → Providers：** 記下啟用的 provider（Google、Email）；**URL Configuration** 記下 Site URL 與 Redirect URLs 的數量。
  6. **Database → Tables：** 確認每張表的 RLS 狀態（是否全部顯示 RLS disabled）。
  7. **Storage：** 記下 bucket 名稱與是否 public（預期有 `trip-covers`）。
  8. **Authentication → Users：** 只記錄使用者總數。
- **費用：** 無。**正式環境變更：** 無（只查看）。
- **完成後驗證：** 把以上數值（不含個資）告訴 Agent，或寫進 `docs/decisions/HUMAN_DECISION_LOG.md`。
- **影響：** 0.2、0.3 備份策略、Phase 1 RLS 設計。

## H4. 安裝 PostgreSQL client — DONE

2026-12-25 本機檢查：psql、pg_dump、pg_restore 17.12，GnuPG 2.4.4。PGDG source 已存在。尚缺 server binaries，owner 另執行：

```bash
sudo apt-get install -y postgresql-17
sudo systemctl disable --now postgresql
# WSL 無 systemd 時：
sudo service postgresql stop
```

## H5. 備份 — DB／R2／Storage 備份與完整性 DONE（最新證據見末節）

**H5-DB DONE**：owner 於 2026-12-24 完成 public-only `public.dump.gpg` + `SHA256SUMS`，已驗證 checksum、解密、pg_restore 串流與六項筆數。還原 NOT VERIFIED。保留成功備份與兩個失敗／partial 目錄原樣。

**H5-Media**：依 MEDIA_BACKUP_RUNBOOK 的新順序執行。Config 僅 `--config ~/.config/trip-record-backup/backup.env`，600、repo 外；GPG 密語僅 tty→fd 3，不建立 passphrase 檔。Storage service role 高權限 key 建議完成後移除。R2 使用 read-only token；未執行雲端備份，不得將工具通過測試標記成媒體完整性 PASS。

## H6. 安裝 Docker（建立本機 Supabase）

- **目的：** 啟動本機 Supabase（Postgres、Auth、Storage、PostgREST），讓開發與測試完全不碰正式環境；同時做 DB 還原演練，並啟用 `tests/e2e-local`。
- **選項 A：** Windows 安裝 **Docker Desktop**，開啟 Settings → Resources → WSL Integration → Ubuntu-24.04。可能需要重新開機。
- **選項 B：** 在 WSL 內安裝 docker-ce（需要 sudo，不需重開 Windows）。參考 <https://docs.docker.com/engine/install/ubuntu/>。
- **磁碟：** Supabase 本機 images 約 3–5 GB，放在 D:（WSL）或 Docker Desktop 的資料位置。安裝前請確認 D: 剩餘空間 > 60 GB。
- **費用：** Docker Desktop 個人與小型非商業使用免費。
- **正式環境變更：** 無。
- **完成後驗證：**
  ```bash
  docker info
  cd <repository-root> && bash scripts/setup/local-setup.sh
  npx supabase start
  npm run test:e2e:local
  ```
- **影響：** 0.4（從 PARTIAL 變成 PASS）、0.3 還原演練、Phase 1 的 RLS 開發與測試。

## H7. Vercel Dashboard（只查看）

- **步驟：** 登入 <https://vercel.com>，進入 Trip Record 專案，記下以下項目（不含值）：
  - Settings → General：Node.js Version、Framework、Build Command
  - Settings → Environment Variables：各變數名稱，以及屬於 Production、Preview、Development 哪些環境
  - Settings → Domains
  - Settings → Git：Production Branch、是否自動部署 Preview
  - Settings → Functions：Fluid compute、Region
  - Settings → Deployment Protection
  - Usage：本月用量
- **費用：** 無。**正式環境變更：** 無。
- **影響：** 0.2 Vercel；Phase 4 MCP 可行性（Node 版本、Fluid、duration）。
- **補充：** 若想讓 Agent 自行查詢，可以在 WSL 執行 `npx vercel login`（互動式登入）。**登入後 Agent 只會用唯讀指令**（`vercel ls`、`vercel inspect`、`vercel env ls`）。

## H8. Cloudflare R2 Dashboard（只查看）

- **步驟：** R2 → `trip-photos`（或實際名稱），記下：
  - Settings：Public access（r2.dev 是否啟用）、Custom Domains、CORS policy
  - Object lifecycle rules
  - Metrics：物件數、儲存量
  - Account 的 R2 用量與方案
- **費用：** 無。**正式環境變更：** 無。
- **影響：** 0.2 R2；照片隱私決策（P1-8）。

## H9. Google Cloud Console（只查看）

- **步驟：**
  - APIs & Services → Enabled APIs：確認 Maps JavaScript API、Places API (New) 是否啟用。
  - Credentials：各 API key 的 Application restrictions（HTTP referrer）與 API restrictions。
  - OAuth consent screen：發布狀態（Testing 或 In production）、測試使用者數量。
  - Billing：帳單帳戶是否啟用、是否設定預算警示。
  - Quotas：每日上限。
- **韓國使用的設定需求：** 不需要另開 API。程式目前預設 `regionCode: TW`，這是程式端的修改，屬於 Phase 5。
- **費用：** 只查看無費用。**建議**設定預算警示，屬帳務設定，由你決定。
- **影響：** 0.2 Google；Phase 5 地圖。

## H10. ChatGPT 帳號確認

- **步驟：**
  1. 確認你的方案（Plus、Pro、Business…）。
  2. ChatGPT web → Settings → 找「Plugins / Apps / Connectors」→ 看有沒有 **Add custom MCP server**（或 Developer mode）。
  3. 若有，記下支援的驗證方式（OAuth、No auth），以及能不能使用寫入型 tool。
  4. 不需要真的建立 connector。
- **費用：** 視方案。依官方文件，自訂 MCP 明確支援 Business/Enterprise/Edu；個人 Plus/Pro **尚未確認**。
- **正式環境變更：** 無。
- **影響：** Phase 4 是否可行，以及要不要先做「JSON 檔匯入」作為替代方案。

## H11. 需要你決定的事項

1. **GitHub repo 目前是 Public。** 雖然沒有發現洩漏的金鑰，但程式碼、表結構與 RLS 未啟用的事實都公開可見。要改成 Private 嗎？（Vercel Hobby 可以連 private repo。）
2. **AGENTS.md、CLAUDE.md、`.agents/`、`.claude/` 是否要 commit 進 repo？** 目前保持未追蹤。
3. **是否同意在 Phase 1 之前先完成 H5 的完整備份？**（強烈建議同意。）
4. **Docker 選項 A 或 B**（H6）。
5. **唯讀 DB 角色**（H5 第 3 點）是否建立。
6. **開發分支要不要 push 到 GitHub 做遠端備份？** 目前已經有本機 bundle，push 需要你明確授權。
7. **`STATUS.md` 舊內容與 `supabase/legacy-migrations/p9_member_roles.sql` 含真實成員暱稱**，早已在公開 repo 的歷史中。要不要在後續 commit 移除？改寫 Git 歷史要另外決定，不建議；改成 Private 通常就夠了。

## 2026-12-25 addendum — 已完成與剩餘 owner actions

**H4 DONE；H5-DB DONE。** owner 2026-12-24 public 加密 dump 已 executed + integrity verified；DB restore NOT VERIFIED。保留既有成功與兩個 failed/partial 目錄，不搬移、覆寫或刪除。

Owner 確認 Supabase Healthy、Free、Singapore、PG 17.6、13 表、RLS 全 disabled、anon/authenticated broad grants、Data API disabled（必須保持）、Dashboard No backups。筆數 trips=6、trip_members=5、groups=3、trip_itinerary=118、trip_expenses=100、trip_photos=543；2 bound / 3 unbound。本機 client 17.12、GnuPG 2.4.4、PGDG source 已確認，無 Docker、無 server binaries。

剩餘優先順序：**媒體 config + R2/Storage 備份／加密／verify／對帳 → PG17 server 安裝並停止 system service → local public drill → Auth/users export decision → 獨立離線副本與後台設定盤點 → 完整 Supabase 本機測試／其他決策**。這些操作都由 owner 在私有終端完成；不要傳送密碼或私有 manifest。完整可複製指令與 stop/resume 規則已寫在兩份 runbook。

## 2026-12-25 addendum — H6 Docker installed; owner drill execution pending

Owner confirms native Docker Engine CE 29.10.2 and Compose 5.8.1 on WSL2 Ubuntu
24.04.4 with systemd (6 CPU / 11 GiB RAM). Docker is sudo-only; owner is not in the
docker group and does not want that changed now. Docker Desktop is not required.
H6 installation is owner-verified; this is not a restore-drill PASS.

Docker drill tooling is ready for the owner commands in
[RESTORE_DRILL_RUNBOOK.md](../../ops/RESTORE_DRILL_RUNBOOK.md): preflight → synthetic
→ paste sanitized summary to coordinator → real `public.dump.gpg` → paste sanitized
summary → teardown. Synthetic **NOT YET RUN**; real **NOT YET RUN**. Keep at least
50 GiB free on D:, checking `df -Pk /mnt/d`, within approximately 27 GiB shared
image/media/database/temp budget. Worker cannot execute Docker or sudo.

Phase 0.4 full local Supabase remains blocked: normal-user `supabase start` cannot
access sudo-only Docker. Owner can decide later between docker group
(root-equivalent), rootless Docker, or keeping sudo-only Docker with the project
Compose drill path only. No global permissions change is part of this work.
Application Auth/PostgREST/Storage usability is NOT VERIFIED by the database drill.


## 2026-12-25 addendum — owner 備份完成與剩餘驗收（本節優先）

以下是 owner 實際執行並驗證的回報，不是 worker 的 production 重跑結果。Phase 0 仍為 **PARTIAL**。

| 項目 | 最新狀態 |
|---|---|
| H5-DB | **DONE：備份與完整性**。2026-12-24 public-schema encrypted dump PASS；Docker owner-run drill 工具已備妥，但 synthetic／real restore drill **NOT YET RUN** |
| H5-R2 | **DONE：備份、完整性與 sample restore**。2026-12-24/25 inventory PASS；1078 objects、826,024,241 bytes，1 encrypted chunk；checksum + decrypt listing PASS；5 objects sample restore PASS。sample-restore 已重跑完整 verify，等同 standalone Step 4；完整本機還原尚未執行（可選） |
| H5-Storage | **DONE：手動備份與完整性**。trip-covers：1 object／2.60 MB；trip-photos：3 objects／10.42 MB。GPG AES256 + SHA-256 + compare with originals PASS；完整服務 restore 未驗證 |
| R2 存取與容量 | Standard／APAC，Public Development URL DISABLED，無 custom domain。密文 791 MiB、目錄合計 1.6 GiB；完成後 D: 可用 76 GiB（歷史量測）。Owner 決定保留明文 staging，不自動刪除 |
| Storage 存取 | 兩 buckets PRIVATE；storage.objects RLS on；7 legacy PERMISSIVE policies 保留，其中 4 條無條件 TO PUBLIC SELECT／INSERT／UPDATE／DELETE。新增 RESTRICTIVE FOR ALL TO anon, authenticated：trip_record_emergency_lockdown，bucket_id NOT IN ('trip-covers', 'trip-photos')；anon／authenticated 各 0 files，admin 4 |
| Production 邊界 | Storage write／delete／API 行為未正式驗證；hotfix 隔離測試不算 production 驗證。替代 policies 套用並驗證前必須保留 lockdown。Data API 必須維持 disabled，hotfix RLS 套用並驗證後由 owner 重新開啟；目前應用無法正常運作。R2 公開 URL 停用使照片顯示中斷，待 hotfix signed URLs 部署 |
| H6 | Docker 已由 owner 安裝並確認，sudo-only；完整 local Supabase stack 的權限方案尚待決策，不以工具就緒宣稱還原成功 |

剩餘 Phase 0 事項依優先順序：

1. **DB restore drill：synthetic → real**，依 [Restore drill runbook](../../ops/RESTORE_DRILL_RUNBOOK.md) 由 owner 執行並保留 sanitized summary。
2. **Storage policy listing**：owner 在私有終端取得 storage schema 的 `pg_policies`，欄位 `policyname, permissive, roles, cmd, qual, with_check`，供 Phase 1 清理設計；不移除緊急 lockdown。
3. **Auth users／identities export decision**：決定匯出與還原範圍；public dump 與 dependency UUID stubs 不包含完整 Auth。
4. **可選完整本機 media restore**；抽樣 PASS 不代表所有 objects 都已還原測試。
5. **Local Supabase stack 決策**：docker group（root-equivalent）、rootless 或維持 sudo-only；本次不更改群組或 daemon。

既有成功、failed／partial 備份保持原樣。僅以 `~/trip-record-backups/database/`、`~/trip-record-backups/r2/`、`~/trip-record-backups/storage/` 記錄分類位置；私人檔案名稱、manifest keys、credentials、hostnames 與帳號資訊不公開。詳見 [Backup and recovery](../../ops/BACKUP_AND_RECOVERY.md)。

## 2026-12-25 addendum — owner-confirmed DB backup / restore PASS

本節取代上方較早的 DB drill pending／NOT VERIFIED 紀錄；證據來自 owner 回報，worker 未讀取真實備份或報告、未連線服務。

- **0.3 DB 備份與還原 PASS（public-schema、隔離演練範圍）**：owner 於 2026-12-24 建立新的加密 public-schema dump（批次 timestamp `20261224T183837Z`），作為 PRIMARY baseline；較早 dump 的密語無法確認，因此建立新副本。舊成功、failed／partial dumps 全部保留，沒有刪除。分類位置僅記 `~/trip-record-backups/database/`。
- Synthetic **PASS（exit 0）**；新 dump real drill **PASS**，image `postgres:17.6`、`server_version_num=170006`，faithful／compatibility 兩模式各 **0 restore errors**。Faithful：`data_restore=pass`、`schema_objects=pass`、`permissions_acl=pass`（ACL restored）；compatibility（`--no-owner --no-acl`）：data／schema pass，permissions `not_verified`。兩模式 `external_dependencies=not_verified`、`app_usability=not_verified`。Teardown **PASS**，無殘留 containers。
- 已還原 13 public tables；13 PK、14 FK 全 validated、0 orphan rows；唯一外部 FK 為 `trip_members.user_id → auth.users`。3 unique、2 check constraints；17 indexes、0 invalid；0 sequences（UUID PK）、0 triggers、0 public functions。Extensions：pgcrypto、plpgsql、uuid-ossp；extension reference inventory 不完整，外部依賴仍未驗證。
- 13 表 RLS 全 disabled；anon、authenticated、service_role 各自對每表持有全部 8 種 table privileges。這是 dump 還原事實，不是安全上線狀態。Data API 維持 disabled、Storage lockdown 保留，待 owner release gates。
- R2 inventory 為 2026-12-24T17:18Z，新 DB dump 為 2026-12-24T18:38Z，約 **80 分鐘 snapshot skew**。Reconcile 必須記錄此時間差，小幅差異須依快照時間解讀，不能直接推定物件遺失。

DB PASS 不涵蓋 Auth users／identities、完整 Supabase services、外部依賴或應用可用性。Phase 0 整體仍 **PARTIAL**：Auth export scope、Storage service restore、完整 local Supabase integration、正式／實機功能驗收、其餘雲端盤點與治理項目依原清單追蹤；完整本機媒體還原屬可選。R2 sample restore 已 PASS。真實欄位 catalog 與 inferred baseline 的校正仍待完成。
