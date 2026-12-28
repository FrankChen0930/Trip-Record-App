# 備份與還原

只由 owner 在停寫後執行；本次 agent 不連 production。`pg_dump`／`pg_dumpall` 用相同或較新的 PostgreSQL 17 client。輸出放 repo 外私有目錄，目錄權限 0700，檔案 0600；勿上傳 Git。wrapper 不讀 dotenv，不顯示 URL／錯誤內容，不覆寫既有檔案。

```bash
umask 077
read -rsp 'Target DB URL: ' launch_db_url; echo
read -rp 'Private absolute backup path: ' launch_backup_file
node scripts/prod/backup.mjs --target-url "$launch_db_url" --output "$launch_backup_file" --confirm 'TRAVEL RECORD BACKUP'
```

wrapper 保存一份同一 snapshot 的 custom schema+data dump：`public`、`auth`、`storage`、所有 `app_*`／`ai_*`、非 plpgsql extension 所在 schema。保留 owner／ACL、序列；另存 `.roles.sql`（無 role password）及 `.catalog.json`（ACL、default ACL、role membership、RLS、policy、constraint、function 清單）。dump／角色／catalog 不在同一交易；所以全程停寫且不做管理設定變更。角色檔包含 managed roles，不可整份直接套入 Supabase。

Storage dump 只含 metadata，不含物件 bytes。另由 owner 匯出 Supabase Storage 物件到私有保存位置；沒有物件副本不能宣稱完整媒體復原。R2 SQL 完全不動物件；可選用已設定私有 remote 的 `rclone copy source:trip-photos private-copy:launch-backup`（禁止 `sync`／刪來源）。保存檔數、大小；不要將真實檔名清單放 public repo。

全新空白 PG17 資料庫演練：先安裝相同 extension，建同名角色但不設登入密碼；用 `psql --set=ON_ERROR_STOP=1` 審核後的角色建立／membership 語句，再 `pg_restore --exit-on-error --single-transaction --dbname "$fresh_db_url" "$launch_backup_file"`。這些語句僅由 owner 執行；URL 只放當次 shell 變數，不進歷史文字或 repo。自動演練共用 disposable server 的既有角色，不重播 roles.sql。

全新 Supabase 專案：先確認 Auth／Storage 版本與 extension／managed role 名稱相容、Google provider 和 redirect 設定已另存。由有權限的 owner 審核 roles／ownership 映射；不能刪或重建 managed roles。還原目標必須是**可丟棄的新專案**，關閉 API／Auth 流量，先確認備份物件清單不會影響其他資料，再以有權限帳號 `pg_restore --clean --if-exists --exit-on-error --single-transaction --dbname "$fresh_db_url" "$launch_backup_file"`；`--clean` 只可對該全新目標使用。權限或 managed schema 不相容時停止，不能忽略錯誤。此 managed-project 還原仍需 owner 實測，本地 PG17 不能證明它成功。

還原後比對 schema、row counts／內容、RLS／ACL、Auth 綁定與物件清單，再啟動對應版本 App。自動 `production-restore` 演練會逐表比較所有 JSON rows（含 auth/storage）與 columns／constraints／policies／ACL／routines／extensions／publication；只輸出成功標記。復原到升級前備份會捨棄備份後寫入，因此先停寫並另保留現況備份，不能在原資料庫直接倒灌。舊 App 只能指向已還原的舊 schema；不可只回退 Vercel 版本。
