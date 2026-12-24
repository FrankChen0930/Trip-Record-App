# HUMAN_ACTION_REQUIRED — Phase 0

- **日期：** 2026-12-24
- **適用分支：** `feat/korea-upgrade-phase-0`（只在本機，沒有 push）
- **說明：** 以下都是 Agent 依安全規則**不能代為執行**、或**缺少權限、工具**的事項。
- **重要：** 請**不要**把密碼、Token、API Key 貼到對話中。需要憑證的步驟，一律寫進本機的忽略檔，由腳本自行讀取。

## 優先順序總覽

| # | 事項 | 平台 | 費用 | 會不會改正式環境 | 解除哪些阻礙 |
|---|---|---|---|---|---|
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
  1. 在 WSL 中用你習慣的編輯器開啟 `/home/frank/projects/travel-record-project/my-trip-app/.env.local`。
  2. 把每個變數存進密碼管理器（例如 Bitwarden 或 1Password 的 Secure Note）。
  3. 不要存到雲端硬碟的明文檔案，也不要貼到任何 AI 對話。
- **費用：** 無。**正式環境變更：** 無。
- **完成後驗證：** 密碼管理器裡能看到所有變數名稱：`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`NEXT_PUBLIC_R2_PUBLIC_URL`、`NEXT_PUBLIC_GOOGLE_MAPS_KEY`、`NEXT_PUBLIC_GOOGLE_MAP_ID`、`GOOGLE_PLACES_API_KEY`、`R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET`、`ALLOWED_ORIGINS`（以實際存在的為準）。
- **影響：** 災難復原。

## H2. 唯讀雲端盤點（Supabase PostgREST schema、各表筆數、成員綁定統計、R2 物件清單、CORS、lifecycle）

- **目的：** 補上稽核無法確認的實際資料：表、欄位、型別、筆數、綁定完成度、R2 容量。這些也是規劃備份容量的依據。
- **現況：** 腳本已寫好，在程式內載入 `.env.local`，只輸出統計與 metadata，不輸出任何值或資料列。但 Agent 執行時**被安全機制擋下**，因為涉及讀取正式憑證。
- **選項 A（建議）：** Claude Code 會在本輪結束時再送出一次該指令，畫面上出現核准提示時選擇允許即可。
- **選項 B：** 自己在 WSL 執行：
  ```bash
  cd /home/frank/projects/travel-record-project/my-trip-app
  node scripts/ops/cloud-inventory.mjs /home/frank/trip-record-backups/inventory-$(date +%Y%m%d)
  ```
- **費用：** 無。只有數十次 REST HEAD/GET，以及 R2 ListObjects 約 1–3 次（Class A，遠低於免費額度）。
- **正式環境變更：** 無，全部唯讀。
- **完成後驗證：** `/home/frank/trip-record-backups/inventory-20261224/cloud-inventory-summary.json` 存在，裡面有 `row_counts`、`member_binding` 與 `r2.object_count`。
- **影響：** 0.2 Supabase/R2 驗收、0.3 容量估算、把 baseline schema 從「推導」升級為「部分驗證」。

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

## H4. 安裝 PostgreSQL client

- **目的：** 用 `pg_dump` 做 schema 與資料備份；用 `psql` 執行本機 seed。
- **步驟（WSL，需要 sudo 密碼）：**
  1. 從 H3 得知伺服器的 PostgreSQL 主版本：Supabase 新專案多為 15 或 17，可在 Dashboard 的 Database → Settings 看到。
  2. 安裝相同或更新的主版本。Ubuntu 24.04 內建 16，若伺服器是 17，需要 PGDG 套件庫：
     ```bash
     sudo apt install -y postgresql-common
     sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
     sudo apt install -y postgresql-client-17
     ```
  3. 確認：`pg_dump --version`。
- **費用：** 無。**正式環境變更：** 無。
- **影響：** H5、0.3。

## H5. 建立備份憑證檔並執行備份

- **目的：** 讓 `scripts/backup/*` 能在**不碰 `.env.local`** 的前提下，執行 DB、R2、Storage 的唯讀備份。
- **步驟：**
  1. 建立檔案（不在 repo 內）：
     ```bash
     install -d -m 700 ~/.config/trip-record-backup
     touch ~/.config/trip-record-backup/backup.env && chmod 600 ~/.config/trip-record-backup/backup.env
     ```
  2. 用編輯器填入以下變數。值從各平台的 Dashboard 取得，**不要貼給 AI**。
     - `SUPABASE_DB_URL`：Supabase → Connect → Session pooler 或 Direct connection string（含 DB 密碼）。建議另外建立一個唯讀 DB 角色，下一點說明。
     - `SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`：只用於下載 Storage 封面。
     - `R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET`：建議在 Cloudflare 另外建立 **Object Read only** 的 API token 給備份用。
  3. （建議）唯讀 DB 角色需要在 Supabase SQL Editor 執行 `create role ... with login password ...; grant select ...`。**這會改變正式環境的角色**，屬於正式變更，是否要做由你決定；也可以直接使用現有的 postgres 連線字串，只執行唯讀指令。
  4. 執行前檢查容量（預設 D: 剩餘 < 50 GB 就停止）：
     ```bash
     cd /home/frank/projects/travel-record-project/my-trip-app
     node scripts/backup/preflight.mjs --help
     ```
  5. 依 `docs/ops/BACKUP_AND_RECOVERY.md` 的順序執行：preflight → `db-dump` → `r2-inventory` → `r2-download` → `storage-backup` → `manifest` → `encrypt` → `verify`。每支腳本都有 `--help`，也可以請 Agent 在你核准後逐步執行。
  6. 加密用的 passphrase 檔（`~/.config/trip-record-backup/passphrase`）第一次執行時會自動產生。**請立刻把內容存到密碼管理器**，否則備份將無法解密。
- **費用：** R2 egress 免費；GET 屬 Class B，約數千次，免費額度是每月 1,000 萬次。Supabase 讀取不計費，但大量讀取會占用免費方案的 egress（約 5 GB/月），DB 很小，影響可忽略。
- **磁碟：** 預估 1–2 GB（R2 原圖與縮圖約 0.8–1.2 GB，加密副本再一倍；完成後可刪除未加密的暫存）。D: 目前剩約 79 GB。
- **正式環境變更：** 無（第 3 點的唯讀角色除外）。
- **完成後驗證：** `node scripts/backup/verify.mjs` 回報 checksum 全部一致，物件數與 inventory 相同，DB 各表筆數與 H2 的統計一致。
- **影響：** 0.3 全部；Phase 1 任何 DB 或權限修改之前的必要條件。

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
  cd /home/frank/projects/travel-record-project/my-trip-app && bash scripts/setup/local-setup.sh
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
