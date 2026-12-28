# 備份與還原

只由 owner 在停寫後執行；本次 agent 不連 production。`pg_dump`／`pg_dumpall` 用相同或較新的 PostgreSQL 17 client。輸出放 repo 外私有目錄，目錄權限 0700，檔案 0600；勿上傳 Git。wrapper 不讀 dotenv，不顯示 URL／錯誤內容，不覆寫既有檔案。TOC／還原清單也留在同一私有目錄。

```bash
umask 077
read -rsp 'Target DB URL: ' launch_db_url; echo
read -rp 'Private absolute backup path: ' launch_backup_file
node scripts/prod/backup.mjs --target-url "$launch_db_url" --output "$launch_backup_file" --confirm 'TRAVEL RECORD BACKUP'
```

wrapper 保存一份同一 snapshot 的 custom schema+data dump：`public`、`auth`、`storage`、所有 `app_*`／`ai_*`、非 plpgsql extension 所在 schema。保留 owner／ACL、序列；另存 `.roles.sql`（無 role password）及 `.catalog.json`（ACL、default ACL、role membership、RLS、policy、constraint、function 清單）。dump／角色／catalog 不在同一交易；所以全程停寫且不做管理設定變更。角色檔包含 managed roles，不可整份直接套入 Supabase。

Storage dump 只含 metadata，不含物件 bytes。另由 owner 匯出 Supabase Storage 物件到私有保存位置；沒有物件副本不能宣稱完整媒體復原。R2 SQL 完全不動物件；可選用已設定私有 remote 的 `rclone copy source:trip-photos private-copy:launch-backup`（禁止 `sync`／刪來源）。保存檔數、大小；不要將真實檔名清單放 public repo。

先在私有目錄產生 TOC（物件清單），再由 wrapper 產生還原清單。以下只由 owner 對**可丟棄的新目標**執行；先關閉 API／Auth 流量，確認目標沒有使用者資料。不要使用 `--clean`，不要在原資料庫倒灌。

```bash
pg_restore --list "$launch_backup_file" > "$launch_backup_file.toc"
# 空白 PG17 用 pg17；全新 Supabase 專案改用 supabase
node scripts/prod/backup.mjs restore-list pg17 "$launch_backup_file.toc" "$launch_backup_file.restore-list"
pg_restore --exit-on-error --single-transaction --use-list "$launch_backup_file.restore-list" --dbname "$fresh_db_url" "$launch_backup_file"
```

- **空白 PG17**：共用 server 的角色，或先審核建立同名角色／membership（不設登入密碼）。清單略過已存在的 `public` CREATE，保留其餘 schema、資料、owner、ACL 與序列；extension 由 archive 建立，先確認 PG17 已有對應 extension 套件。不要預建 archive 會建立的其他 schema／extension。
- **全新 Supabase**：將上例 `pg17` 改為 `supabase`。清單略過既有 `public/auth/storage` CREATE；還原 `public` App 物件與所有已備份 `app_*`／`ai_*`，保留 owner／ACL／RLS。`auth/storage` 只還原 `auth.users`、`auth.identities`、`storage.buckets`、`storage.objects` 資料，並依 users → identities → buckets → objects 排序，先於 App 資料還原以符合既有外鍵；不帶入 session、refresh token、平台 migration history、managed definitions／ACL／policy。Auth／Storage 的表、函式、trigger、角色及內部狀態由新 Supabase 建立。完整 archive 仍保留原始內容供私下核對。

Supabase 還原前須由 owner 核對 Auth／Storage 版本、這四張表的 columns／constraints、角色／ownership 映射、extension 與 TOC；確認四表為空，也沒有自訂 Auth trigger 會重複新增 App rows。不可刪除 managed roles／objects，不可整份套 `.roles.sql`。archive 中若有新專案已建立的 extension，須從私有 restore-list 移除對應 `EXTENSION` 與 `COMMENT - EXTENSION` entries，並核對版本一致；其他衝突先停止，不忽略錯誤。

Supabase 模式不還原舊 Storage policy／managed ACL。服務持續關閉，owner 須從已備份版本的 reviewed SQL 重建 App 的 Storage policy／必要 grants，核對 private buckets、RLS 與 caller 權限，再開流量。Google provider／redirect／SMTP／金鑰與物件 bytes 都不在 SQL 還原範圍，須另行設定／回存。不復用舊 session，使用者重新 Google 登入；核對 identities 仍綁定原 user UUID。managed-project 還原與這些操作仍需 owner 實測；本地 PG17 不能證明它成功。

還原後比對 schema、row counts／內容、RLS／ACL、Auth 綁定與物件清單，再啟動對應版本 App。自動 `production-restore` 演練會逐表比較所有 JSON rows（含 auth/storage）與 columns／constraints／policies／ACL／routines／extensions／publication；只輸出成功標記。復原到升級前備份會捨棄備份後寫入，因此先停寫並另保留現況備份，不能在原資料庫直接倒灌。舊 App 只能指向已還原的舊 schema；不可只回退 Vercel 版本。
